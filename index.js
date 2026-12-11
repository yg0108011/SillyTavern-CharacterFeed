/**
 * 角色卡信息流 Character Feed v1.2.0
 * SillyTavern 第三方扩展：把角色卡列表改成小红书风格的双列信息流。
 * 自定义「一句话简介 + 标签」存储在酒馆扩展设置中，不修改原角色卡数据。
 */
'use strict';

const MODULE_NAME = 'character_feed';
const VERSION = '1.2.0';
const LOG = '[CharacterFeed]';

// 若你的酒馆版本中按钮 id 不同，改这里即可。
const CONFIG = {
    selectors: {
        newCharacter: '#create_button',
        importFile: '#character_import_file',
        importButton: '#character_import_button',
    },
};

// 关键布局的内联兜底样式：即使 style.css 没被加载，界面也必须是满屏可用的状态
const CRITICAL_CSS = `
#cf-overlay{position:fixed !important;top:0 !important;left:0 !important;right:0 !important;bottom:0 !important;
  width:100% !important;height:100% !important;display:flex;flex-direction:column;
  background:#0b0e14 !important;color:#e5e7eb;z-index:40000 !important;font-size:14px;}
#cf-overlay .cf-topbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;
  background:#131720;border-bottom:1px solid rgba(255,255,255,.08);}
#cf-overlay .cf-search{flex:1 1 140px;display:flex;align-items:center;gap:6px;
  background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:0 11px;min-width:140px;}
#cf-overlay .cf-search input{flex:1;min-width:0;height:36px;background:transparent;border:none;outline:none;color:#e5e7eb;}
#cf-overlay #cf-feed{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:12px;align-content:start;}
#cf-overlay .cf-card{display:flex;flex-direction:column;gap:8px;padding:10px;min-height:120px;
  background:#191e2a;border:1px solid rgba(255,255,255,.08);border-radius:14px;cursor:pointer;color:#e5e7eb;}
#cf-overlay .cf-card-intro{margin:0;font-size:12.5px;line-height:1.5;color:#cbd5e1;word-break:break-word;}
#cf-overlay .cf-card-tags{display:flex;flex-wrap:wrap;gap:5px;}
#cf-overlay .cf-tag{font-size:11px;padding:3px 7px;border-radius:999px;background:rgba(96,165,250,.18);color:#93c5fd;}
#cf-overlay .cf-card-head{display:flex;align-items:center;gap:8px;}
#cf-overlay .cf-avatar-wrap{width:40px;height:40px;border-radius:50%;overflow:hidden;background:#2a3140;flex:none;}
#cf-overlay .cf-card-avatar{width:100%;height:100%;object-fit:cover;display:block;}
#cf-overlay .cf-card-name{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#cf-overlay .cf-empty{grid-column:1/-1;padding:60px 20px;text-align:center;color:#9ca3af;}
#cf-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:50000;
  background:rgba(0,0,0,.88);color:#fff;padding:10px 14px;border-radius:10px;font-size:13px;}
#cf-modal{position:fixed;top:0;left:0;right:0;bottom:0;z-index:46000;display:none;
  align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.62);}
#cf-modal.cf-visible{display:flex;}
`;

const MINIMAL_CSS = CRITICAL_CSS;

const defaultSettings = () => ({
    randomEnabled: false,
    editMode: false,
    sortAZ: false,
    favOnly: false,
    characters: {}, // name -> { intro, tags, tagsEdited }
});

let ST = null;
let ctx = null;
let settings = null;
let initialized = false;
let booted = false;
let editingName = null;
let editingTags = [];
let searchTimer = null;
let toastTimer = null;

const $ = (sel, root = document) => root.querySelector(sel);

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

// ---------- 样式注入 ----------
function appendStyle(id, css) {
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = css;
    document.head.appendChild(style);
}

/**
 * 酒馆有时不会把扩展的 style.css 挂上去（主题 / 安卓宿主环境都可能），
 * 这里主动把样式表抓下来注入，抓不到就退回内置关键样式。
 */
function injectStyles() {
    appendStyle('cf-critical-style', CRITICAL_CSS);
    if (document.getElementById('cf-style')) return;
    let href = '';
    try {
        href = new URL('./style.css', import.meta.url).href;
    } catch (err) {
        console.warn(LOG, '无法定位 style.css', err);
    }
    if (!href) return;
    fetch(href)
        .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((css) => {
            if (css && css.length > 200) appendStyle('cf-style', css);
        })
        .catch((err) => {
            console.warn(LOG, 'style.css 注入失败，使用内置关键样式', err);
            appendStyle('cf-style', MINIMAL_CSS);
        });
}

// ---------- 等待酒馆全局对象 ----------
function waitForSillyTavern(timeout = 15000) {
    return new Promise((resolve) => {
        if (window.SillyTavern) return resolve(window.SillyTavern);
        let waited = 0;
        const timer = setInterval(() => {
            waited += 100;
            if (window.SillyTavern) {
                clearInterval(timer);
                resolve(window.SillyTavern);
            } else if (waited >= timeout) {
                clearInterval(timer);
                resolve(null);
            }
        }, 100);
    });
}

// ---------- 设置 ----------
function getSettings() {
    ctx = ST.getContext();
    if (!ctx.extensionSettings) ctx.extensionSettings = {};
    if (!ctx.extensionSettings[MODULE_NAME]) ctx.extensionSettings[MODULE_NAME] = defaultSettings();
    const s = ctx.extensionSettings[MODULE_NAME];
    const d = defaultSettings();
    for (const key of Object.keys(d)) {
        if (!Object.hasOwn(s, key)) s[key] = d[key];
    }
    settings = s;
    return s;
}

function saveSettings() {
    try { ctx.saveSettingsDebounced(); } catch (err) { console.error(LOG, err); }
}

function charStore(name) {
    const s = getSettings();
    if (!s.characters[name]) s.characters[name] = { intro: '', tags: [], tagsEdited: false };
    return s.characters[name];
}

function getCharacters() {
    return (ctx && Array.isArray(ctx.characters)) ? ctx.characters : [];
}

function isFav(ch) { return !!(ch.fav || ch.favorite || ch.starred); }
function getIntro(ch) { return charStore(ch.name).intro || ''; }

function getTags(ch) {
    const store = charStore(ch.name);
    if (store.tagsEdited) return Array.isArray(store.tags) ? store.tags : [];
    return Array.isArray(ch.tags) ? ch.tags.slice() : [];
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function toast(msg) {
    const node = $('#cf-toast');
    if (!node) return;
    node.textContent = msg;
    node.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.style.opacity = '0'; }, 2600);
}

function avatarFallback(name) {
    const div = el('div', 'cf-avatar-fallback');
    div.textContent = (name || '?').trim().charAt(0).toUpperCase();
    return div;
}

// ---------- 渲染 ----------
function filteredCharacters() {
    const query = ($('#cf-search-input')?.value || '').trim().toLowerCase();
    let list = getCharacters().slice();

    if (settings.favOnly) list = list.filter(isFav);
    if (settings.sortAZ) {
        list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN', { numeric: true }));
    }
    if (settings.randomEnabled) shuffle(list);

    if (query) {
        list = list.filter((c) => {
            if ((c.name || '').toLowerCase().includes(query)) return true;
            if (getTags(c).some((t) => String(t).toLowerCase().includes(query))) return true;
            if (getIntro(c).toLowerCase().includes(query)) return true;
            return false;
        });
    }
    return list;
}

function renderCard(ch) {
    const card = el('article', 'cf-card');
    card.dataset.name = ch.name || '';

    if (settings.editMode) {
        const badge = el('button', 'cf-card-edit', '✎');
        badge.type = 'button';
        badge.title = '编辑一句话与标签';
        badge.addEventListener('click', (e) => { e.stopPropagation(); openEditor(ch); });
        card.appendChild(badge);
    }

    const tags = getTags(ch);
    if (tags.length) {
        const row = el('div', 'cf-card-tags');
        tags.slice(0, 6).forEach((t) => row.appendChild(el('span', 'cf-tag', String(t))));
        card.appendChild(row);
    }

    const head = el('div', 'cf-card-head');
    const avatarWrap = el('div', 'cf-avatar-wrap');
    if (ch.avatar) {
        const img = el('img', 'cf-card-avatar');
        img.src = ch.avatar;
        img.alt = ch.name || '';
        img.addEventListener('error', () => {
            img.remove();
            avatarWrap.appendChild(avatarFallback(ch.name));
        }, { once: true });
        avatarWrap.appendChild(img);
    } else {
        avatarWrap.appendChild(avatarFallback(ch.name));
    }
    head.appendChild(avatarWrap);

    const meta = el('div', 'cf-card-meta');
    meta.appendChild(el('div', 'cf-card-name', ch.name || '(未命名)'));
    if (isFav(ch)) meta.appendChild(el('span', 'cf-fav-star', '★'));
    head.appendChild(meta);
    card.appendChild(head);

    const intro = getIntro(ch);
    const introEl = el('p', 'cf-card-intro');
    introEl.textContent = intro || '暂无简介，点右上角 ✎ 后编辑';
    if (!intro) introEl.classList.add('cf-empty-intro');
    card.appendChild(introEl);

    card.addEventListener('click', () => {
        if (settings.editMode) openEditor(ch);
        else selectCharacter(ch);
    });

    return card;
}

function showFeedMessage(msg) {
    const feed = $('#cf-feed');
    if (!feed) return;
    feed.replaceChildren();
    feed.appendChild(el('div', 'cf-empty', msg));
}

function renderFeed() {
    try {
        const feed = $('#cf-feed');
        if (!feed) return;
        const all = getCharacters();
        const list = filteredCharacters();
        feed.replaceChildren();

        if (all.length === 0) {
            showFeedMessage('读不到角色卡列表（ctx.characters 为空）。请先进一次角色管理页，再回到这里试试。');
            return;
        }
        if (list.length === 0) {
            showFeedMessage(settings.favOnly ? '没有已收藏的角色卡' : '没有匹配的角色卡');
            return;
        }

        const frag = document.createDocumentFragment();
        for (const ch of list) frag.appendChild(renderCard(ch));
        feed.appendChild(frag);
        console.debug(LOG, `渲染 ${list.length} 张角色卡`);
    } catch (err) {
        console.error(LOG, 'renderFeed 失败', err);
        showFeedMessage(`渲染失败：${err && err.message ? err.message : err}`);
    }
}

function selectCharacter(ch) {
    try {
        const idx = getCharacters().indexOf(ch);
        if (idx < 0) return;
        if (typeof ctx.selectCharacterById === 'function') { ctx.selectCharacterById(String(idx)); return; }
        if (typeof window.selectCharacterById === 'function') { window.selectCharacterById(String(idx)); return; }
    } catch (err) {
        console.warn(LOG, 'selectCharacter', err);
    }
    toast('当前酒馆版本未暴露选择角色接口，可点右上角 ✎ 进入编辑模式');
}

// ---------- 编辑 ----------
function renderEditorTags() {
    const wrap = $('#cf-editor-tags');
    if (!wrap) return;
    wrap.replaceChildren();
    editingTags.forEach((t, i) => {
        const chip = el('span', 'cf-editor-tag');
        chip.appendChild(document.createTextNode(String(t)));
        const x = el('button', 'cf-editor-tag-x', '✕');
        x.type = 'button';
        x.addEventListener('click', () => { editingTags.splice(i, 1); renderEditorTags(); });
        chip.appendChild(x);
        wrap.appendChild(chip);
    });
    if (editingTags.length === 0) {
        wrap.appendChild(el('span', 'cf-editor-tag-hint', '还没有标签，输入后点「添加」'));
    }
}

function openEditor(ch) {
    editingName = ch.name;
    editingTags = getTags(ch).slice();

    $('#cf-editor-name').textContent = ch.name || '(未命名)';
    const avatarWrap = $('#cf-editor-avatar');
    avatarWrap.replaceChildren();
    if (ch.avatar) {
        const img = el('img', 'cf-editor-avatar-img');
        img.src = ch.avatar;
        img.addEventListener('error', () => {
            img.remove();
            avatarWrap.appendChild(avatarFallback(ch.name));
        }, { once: true });
        avatarWrap.appendChild(img);
    } else {
        avatarWrap.appendChild(avatarFallback(ch.name));
    }

    $('#cf-editor-intro').value = getIntro(ch);
    $('#cf-editor-tag-input').value = '';
    renderEditorTags();
    const modal = $('#cf-modal');
    modal.classList.add('cf-visible');
    modal.style.display = 'flex';
    setTimeout(() => $('#cf-editor-intro')?.focus(), 60);
}

function closeEditor() {
    const modal = $('#cf-modal');
    if (!modal) return;
    modal.classList.remove('cf-visible');
    modal.style.display = 'none';
    editingName = null;
}

function saveEditor() {
    if (!editingName) return;
    const store = charStore(editingName);
    store.intro = ($('#cf-editor-intro').value || '').trim();
    store.tags = editingTags.slice();
    store.tagsEdited = true;
    saveSettings();
    closeEditor();
    renderFeed();
    toast('已保存');
}

function addTag() {
    const input = $('#cf-editor-tag-input');
    const value = (input?.value || '').trim();
    if (!value) return;
    if (!editingTags.includes(value)) editingTags.push(value);
    input.value = '';
    renderEditorTags();
    input.focus();
}

// ---------- 动作 ----------
function clickFirst(selectors, fallbackMessage) {
    for (const selector of selectors) {
        if (!selector) continue;
        const node = $(selector);
        if (node) { node.click(); return true; }
    }
    toast(fallbackMessage);
    return false;
}

function runNewCharacter() {
    const ok = clickFirst(
        [CONFIG.selectors.newCharacter, '#new-character-button', '#create-character-button'],
        '未找到「新建角色」按钮，请先打开「角色管理」页面'
    );
    if (ok) closeOverlay();
}

function runImport() {
    const ok = clickFirst(
        [CONFIG.selectors.importFile, CONFIG.selectors.importButton, '#import_character_button'],
        '未找到「导入角色卡」按钮，请先打开「角色管理」页面'
    );
    if (ok) closeOverlay();
}

function setMenuOpen(open) {
    $('#cf-menu')?.classList.toggle('cf-visible', !!open);
}

function toggleMenu() {
    const menu = $('#cf-menu');
    setMenuOpen(!menu?.classList.contains('cf-visible'));
}

function updateMenuState() {
    $('#cf-sort-az')?.classList.toggle('cf-active', !!settings.sortAZ);
    $('#cf-fav-only')?.classList.toggle('cf-active', !!settings.favOnly);
}

function setEditMode(on) {
    settings.editMode = !!on;
    saveSettings();
    $('#cf-edit-btn')?.classList.toggle('cf-active', settings.editMode);
    if (settings.editMode) toast('编辑模式已开启，点击角色卡即可编辑');
    renderFeed();
}

function syncControls() {
    const randomToggle = $('#cf-random-toggle');
    if (randomToggle) randomToggle.checked = !!settings.randomEnabled;
    $('#cf-edit-btn')?.classList.toggle('cf-active', !!settings.editMode);
    updateMenuState();
}

function openOverlay() {
    try {
        getSettings();
        const overlay = $('#cf-overlay');
        if (!overlay) return;
        overlay.style.display = 'flex';
        overlay.classList.add('cf-open');
        document.body.classList.add('cf-overlay-open');
        renderFeed();
    } catch (err) {
        console.error(LOG, 'openOverlay failed', err);
        toast('打开失败，请查看浏览器控制台');
    }
}

function closeOverlay() {
    const overlay = $('#cf-overlay');
    if (overlay) {
        overlay.classList.remove('cf-open');
        overlay.style.display = 'none';
    }
    document.body.classList.remove('cf-overlay-open');
    closeEditor();
    setMenuOpen(false);
}

// ---------- UI 结构 ----------
function buildUI() {
    if ($('#cf-overlay')) return;

    const root = el('div');
    root.id = 'cf-root';
    root.innerHTML = `
      <button id="cf-fab" class="cf-fab" type="button" title="打开角色卡信息流">🎭</button>
      <div id="cf-toast" class="cf-toast" role="status"></div>

      <div id="cf-overlay" class="cf-overlay" aria-hidden="true">
        <header class="cf-topbar">
          <button id="cf-close" class="cf-icon-btn" type="button" title="关闭">✕</button>
          <button id="cf-menu-btn" class="cf-icon-btn" type="button" title="更多功能">☰</button>
          <div class="cf-actions">
            <button id="cf-new" class="cf-chip-btn" type="button">＋ 新建</button>
            <button id="cf-import" class="cf-chip-btn" type="button">⬆ 导入</button>
          </div>
          <div class="cf-spacer"></div>
          <label class="cf-switch" title="随机推送角色卡">
            <input id="cf-random-toggle" type="checkbox">
            <span class="cf-switch-track"><span class="cf-switch-thumb"></span></span>
            <span class="cf-switch-text">随机</span>
          </label>
          <button id="cf-edit-btn" class="cf-icon-btn" type="button" title="编辑卡片">✎</button>
          <div class="cf-search">
            <span class="cf-search-icon">🔍</span>
            <input id="cf-search-input" type="search" placeholder="搜索角色卡" autocomplete="off">
          </div>
          <div id="cf-menu" class="cf-menu">
            <button id="cf-sort-az" class="cf-menu-item" type="button">↕ 按名称 A-Z</button>
            <button id="cf-fav-only" class="cf-menu-item" type="button">★ 只看收藏</button>
            <button id="cf-refresh" class="cf-menu-item" type="button">↻ 刷新列表</button>
          </div>
        </header>
        <main id="cf-feed" class="cf-feed"></main>
      </div>

      <div id="cf-modal" class="cf-modal" role="dialog" aria-modal="true">
        <div class="cf-modal-panel">
          <div class="cf-modal-head">
            <div id="cf-editor-avatar" class="cf-editor-avatar"></div>
            <div id="cf-editor-name" class="cf-editor-name"></div>
            <button id="cf-editor-close" class="cf-icon-btn" type="button" title="关闭">✕</button>
          </div>
          <label class="cf-field-label" for="cf-editor-intro">一句话简介（不限字数）</label>
          <textarea id="cf-editor-intro" class="cf-editor-intro" rows="3" placeholder="写一句话介绍这个角色卡…"></textarea>
          <label class="cf-field-label" for="cf-editor-tag-input">标签（由你添加）</label>
          <div class="cf-editor-tag-row">
            <input id="cf-editor-tag-input" class="cf-editor-tag-input" type="text" placeholder="输入标签后回车或点添加">
            <button id="cf-editor-tag-add" class="cf-chip-btn" type="button">添加</button>
          </div>
          <div id="cf-editor-tags" class="cf-editor-tags"></div>
          <div class="cf-modal-actions">
            <button id="cf-editor-cancel" class="cf-btn cf-btn-ghost" type="button">取消</button>
            <button id="cf-editor-save" class="cf-btn cf-btn-primary" type="button">保存</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    // 关键布局用内联样式再兜一次，防止主题把扩展样式覆盖掉
    const overlay = $('#cf-overlay');
    overlay.style.display = 'none';
    const fab = $('#cf-fab');
    fab.style.position = 'fixed';
    fab.style.right = '14px';
    fab.style.bottom = 'calc(88px + env(safe-area-inset-bottom))';
    fab.style.zIndex = '45000';
    $('#cf-toast').style.opacity = '0';
    $('#cf-toast').style.transition = 'opacity .2s';
    $('#cf-modal').style.display = 'none';
}

/** 在酒馆 ✨ 扩展菜单里加一个入口，比悬浮球更好找 */
function addMenuEntry() {
    if ($('#cf-menu-entry')) return true;
    const menu = $('#extensionsMenu');
    if (!menu) return false;

    const item = el('div', 'list-group-item flex-container flexGap5 interactable cf-menu-entry');
    item.id = 'cf-menu-entry';
    item.tabIndex = 0;
    item.title = '角色卡信息流';
    const icon = el('div', 'fa-solid fa-table-cells-large extensionsMenuExtensionButton');
    item.appendChild(icon);
    item.appendChild(el('span', null, '角色卡信息流'));
    item.addEventListener('click', openOverlay);
    menu.appendChild(item);
    return true;
}

function bindUI() {
    $('#cf-fab').addEventListener('click', openOverlay);
    $('#cf-close').addEventListener('click', closeOverlay);
    $('#cf-menu-btn').addEventListener('click', toggleMenu);

    $('#cf-new').addEventListener('click', runNewCharacter);
    $('#cf-import').addEventListener('click', runImport);

    $('#cf-edit-btn').addEventListener('click', () => setEditMode(!settings.editMode));

    $('#cf-random-toggle').addEventListener('change', (e) => {
        settings.randomEnabled = e.target.checked;
        saveSettings();
        renderFeed();
    });

    const searchInput = $('#cf-search-input');
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(renderFeed, 180);
    });

    $('#cf-sort-az').addEventListener('click', () => {
        settings.sortAZ = !settings.sortAZ;
        saveSettings();
        updateMenuState();
        setMenuOpen(false);
        renderFeed();
    });
    $('#cf-fav-only').addEventListener('click', () => {
        settings.favOnly = !settings.favOnly;
        saveSettings();
        updateMenuState();
        setMenuOpen(false);
        renderFeed();
    });
    $('#cf-refresh').addEventListener('click', () => {
        setMenuOpen(false);
        renderFeed();
        toast('已刷新');
    });

    $('#cf-editor-close').addEventListener('click', closeEditor);
    $('#cf-editor-cancel').addEventListener('click', closeEditor);
    $('#cf-editor-save').addEventListener('click', saveEditor);
    $('#cf-editor-tag-add').addEventListener('click', addTag);
    $('#cf-editor-tag-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); addTag(); }
    });

    const modal = $('#cf-modal');
    modal.addEventListener('click', (e) => { if (e.target === modal) closeEditor(); });

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if ($('#cf-modal')?.classList.contains('cf-visible')) closeEditor();
        else if ($('#cf-overlay')?.classList.contains('cf-open')) closeOverlay();
    });

    document.addEventListener('click', (e) => {
        const menu = $('#cf-menu');
        if (menu?.classList.contains('cf-visible') && !menu.contains(e.target) && e.target !== $('#cf-menu-btn')) {
            setMenuOpen(false);
        }
    });
}

// ---------- 初始化 ----------
function init() {
    if (initialized) return;
    try {
        injectStyles();
        getSettings();
        buildUI();
        bindUI();
        syncControls();

        if (!addMenuEntry()) {
            let tries = 0;
            const timer = setInterval(() => {
                tries += 1;
                if (addMenuEntry() || tries > 40) clearInterval(timer);
            }, 250);
        }

        const es = ctx.eventSource;
        const et = ctx.event_types;
        if (es && et) {
            const refreshIfOpen = () => {
                if ($('#cf-overlay')?.classList.contains('cf-open')) renderFeed();
            };
            [et.CHARACTER_EDITED, et.CHARACTER_DELETED, et.CHARACTER_DUPLICATED, et.CHAT_CHANGED].forEach((type) => {
                if (type) es.on(type, refreshIfOpen);
            });
        }

        initialized = true;
        console.log(LOG, `v${VERSION} ready, characters=${getCharacters().length}`);
    } catch (err) {
        console.error(LOG, '初始化失败', err);
        toast('角色卡信息流初始化失败，请查看浏览器控制台');
    }
}

async function boot() {
    if (booted) return;
    booted = true;
    console.log(LOG, `v${VERSION} loading`);

    injectStyles();

    ST = await waitForSillyTavern();
    if (!ST) {
        console.error(LOG, '未找到 SillyTavern 全局对象，扩展未运行。请确认是安装在酒馆网页里，而不是别的页面。');
        return;
    }

    // 便于手动调用：控制台输入 CharacterFeed.open()
    window.CharacterFeed = { open: openOverlay, close: closeOverlay, version: VERSION };

    ctx = ST.getContext();
    const es = ctx.eventSource;
    const et = ctx.event_types;
    if (es && et && et.APP_READY) {
        es.on(et.APP_READY, init);
        setTimeout(() => { if (!initialized) init(); }, 3000);
    } else {
        init();
    }
}

boot().catch((err) => console.error(LOG, 'boot failed', err));
