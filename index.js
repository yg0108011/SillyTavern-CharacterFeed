/**
 * 角色卡信息流 Character Feed v1.1.0
 * SillyTavern 第三方扩展：把角色卡列表改成小红书风格的双列信息流。
 * 自定义「一句话简介 + 标签」存储在酒馆扩展设置中，不修改原角色卡数据。
 */
'use strict';

const MODULE_NAME = 'character_feed';
const VERSION = '1.1.0';
const LOG = '[CharacterFeed]';

// 若你的酒馆版本中按钮 id 不同，改这里即可。
const CONFIG = {
    selectors: {
        newCharacter: '#create_button',
        importFile: '#character_import_file',
        importButton: '#character_import_button',
    },
};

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
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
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

function renderFeed() {
    const feed = $('#cf-feed');
    if (!feed) return;
    const list = filteredCharacters();
    feed.replaceChildren();

    if (list.length === 0) {
        const empty = el('div', 'cf-empty');
        empty.textContent = settings.favOnly
            ? '没有已收藏的角色卡'
            : '还没有角色卡，点左上角「新建」或「导入」开始';
        feed.appendChild(empty);
        return;
    }

    const frag = document.createDocumentFragment();
    for (const ch of list) frag.appendChild(renderCard(ch));
    feed.appendChild(frag);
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
    $('#cf-modal').classList.add('cf-visible');
    setTimeout(() => $('#cf-editor-intro')?.focus(), 60);
}

function closeEditor() {
    $('#cf-modal')?.classList.remove('cf-visible');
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
        $('#cf-overlay')?.classList.add('cf-open');
        document.body.classList.add('cf-overlay-open');
        renderFeed();
    } catch (err) {
        console.error(LOG, 'openOverlay failed', err);
        toast('打开失败，请查看浏览器控制台');
    }
}

function closeOverlay() {
    $('#cf-overlay')?.classList.remove('cf-open');
    document.body.classList.remove('cf-overlay-open');
    closeEditor();
    setMenuOpen(false);
}

// ---------- UI 结构 ----------
function buildUI() {
    if ($('#cf-overlay')) return;

    const root = el('div');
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
        getSettings();
        buildUI();
        bindUI();
        syncControls();

        if (!addMenuEntry()) {
            // 扩展菜单可能还没渲染出来，稍后再试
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
        console.log(LOG, `v${VERSION} ready`);
    } catch (err) {
        console.error(LOG, '初始化失败', err);
        toast('角色卡信息流初始化失败，请查看浏览器控制台');
    }
}

async function boot() {
    if (booted) return;
    booted = true;
    console.log(LOG, `v${VERSION} loading`);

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
        // 兜底：页面已就绪而事件没来（部分版本）
        setTimeout(() => { if (!initialized) init(); }, 3000);
    } else {
        init();
    }
}

// 不在模块顶层抛错，避免一个异常导致整个扩展静默失效
boot().catch((err) => console.error(LOG, 'boot failed', err));
