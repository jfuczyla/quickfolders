'use strict';

const { Clutter, Gio, GLib, Meta, Shell, St } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;
const Main = imports.ui.main;

const SETTINGS_SCHEMA = 'org.gnome.shell.extensions.quickfolders';
const SHORTCUT_KEY = 'shortcut';
const FOLDER_COUNT_KEY = 'folder-count';
const OVERLAY_OPACITY_KEY = 'overlay-opacity';
const MAX_FOLDER_SLOTS = 20;

const BUTTON_SIZE = 90;
const MIN_RADIUS = 126;
const ANIM_DURATION = 300;
const CENTER_DOT_SIZE = 10;
const START_RADIUS = 28;
const CLOSE_DURATION = 260;

class QuickFoldersExtension {
    constructor() {
        this._settings = null;
        this._overlay = null;
        this._isOpen = false;
        this._modalActive = false;
        this._keybindingAdded = false;
        this._petalButtons = [];
        this._centerDot = null;
        this._centerX = 0;
        this._centerY = 0;
        this._closingOverlay = null;
        this._shortcutChangedId = 0;
        this._overlayOpacityChangedId = 0;
    }

    // ── Color utilities ─────────────────────────────────────────────

    _hexToRgb(hex) {
        if (!hex || hex.length < 7 || hex[0] !== '#')
            return null;

        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);

        if (isNaN(r) || isNaN(g) || isNaN(b))
            return null;

        return { r, g, b };
    }

    _rgba(rgb, alpha) {
        return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
    }

    _mixRgb(base, accent, amount) {
        return {
            r: Math.round(base.r + (accent.r - base.r) * amount),
            g: Math.round(base.g + (accent.g - base.g) * amount),
            b: Math.round(base.b + (accent.b - base.b) * amount),
        };
    }

    _getPetalPalette(tintColor, { hover = false, missing = false } = {}) {
        const accent = this._hexToRgb(tintColor) || { r: 53, g: 132, b: 228 };
        const surface = { r: 40, g: 40, b: 44 };
        const borderBase = { r: 255, g: 255, b: 255 };
        const textBase = { r: 255, g: 255, b: 255 };

        const bgMix = hover ? 0.24 : 0.12;

        return {
            background: this._mixRgb(surface, accent, bgMix),
            border: this._mixRgb(borderBase, accent, 0.16),
            textColor: this._mixRgb(textBase, accent, 0.12),
            shadow: accent,
            hover,
            missing,
        };
    }

    _applyPetalVisualState(btn, tintColor, options = {}) {
        const palette = this._getPetalPalette(tintColor, options);
        const bgAlpha = 1.0;
        const borderAlpha = palette.hover ? 0.34 : 0.24;

        btn.set_style([
            `background-color: ${this._rgba(palette.background, bgAlpha)};`,
            `border-color: ${this._rgba(palette.border, borderAlpha)};`,
            'box-shadow: none;',
        ].join(' '));

        if (btn._qfLabel)
            btn._qfLabel.set_style(`color: ${this._rgba(palette.textColor, palette.missing ? 0.78 : 1)};`);
    }

    // ── Path utilities ──────────────────────────────────────────────

    _expandPath(path) {
        const trimmed = path.trim();
        if (!trimmed)
            return '';
        if (trimmed === '~')
            return GLib.get_home_dir();
        if (trimmed.startsWith('~/'))
            return GLib.build_filenamev([GLib.get_home_dir(), trimmed.slice(2)]);
        return trimmed;
    }

    _getFolderUri(path) {
        const trimmed = path.trim();
        if (!trimmed)
            return null;
        if (GLib.uri_parse_scheme(trimmed))
            return trimmed;
        return Gio.File.new_for_path(this._expandPath(trimmed)).get_uri();
    }

    // ── Folder data ─────────────────────────────────────────────────

    _getConfiguredFolders() {
        const folders = [];
        const count = Math.min(this._settings.get_int(FOLDER_COUNT_KEY), MAX_FOLDER_SLOTS);
        for (let i = 1; i <= count; i++) {
            const rawPath = this._settings.get_string(`path-${i}`).trim();
            if (!rawPath)
                continue;

            const expandedPath = this._expandPath(rawPath);
            const configuredName = this._settings.get_string(`name-${i}`).trim();
            const color = this._settings.get_string(`color-${i}`).trim();
            const parts = expandedPath.split('/');
            const fallbackName = parts[parts.length - 1] || rawPath;

            folders.push({
                label: configuredName || fallbackName,
                path: rawPath,
                expandedPath,
                color,
            });
        }
        return folders;
    }

    // ── Actions ─────────────────────────────────────────────────────

    _openFolder(path) {
        try {
            const uri = this._getFolderUri(path);
            if (!uri)
                return;

            Gio.AppInfo.launch_default_for_uri_async(
                uri,
                global.create_app_launch_context(0, -1),
                null,
                (_src, res) => {
                    try {
                        Gio.AppInfo.launch_default_for_uri_finish(res);
                    } catch (err) {
                        logError(err, 'Quick Folders: failed to open folder');
                        Main.notifyError('Quick Folders', `Unable to open: ${path}`);
                    }
                }
            );
        } catch (err) {
            logError(err, 'Quick Folders: failed to open folder');
            Main.notifyError('Quick Folders', 'Unable to open the selected folder');
        }
    }

    // ── Radius calculation ──────────────────────────────────────────

    _calculateRadius(n) {
        const minSpacing = BUTTON_SIZE * 1.34;
        const needed = n * minSpacing / (2 * Math.PI);
        return Math.max(MIN_RADIUS, needed);
    }

    // ── Async existence check (non-blocking) ────────────────────────

    _checkFolderExistsAsync(expandedPath, btn, tintColor) {
        const file = Gio.File.new_for_path(expandedPath);
        file.query_info_async(
            Gio.FILE_ATTRIBUTE_STANDARD_TYPE,
            Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_LOW,
            null,
            (_source, result) => {
                try {
                    const info = file.query_info_finish(result);
                    btn._qfMissing = info.get_file_type() !== Gio.FileType.DIRECTORY;
                } catch (_e) {
                    btn._qfMissing = true;
                }

                if (btn.get_parent())
                    this._applyPetalVisualState(btn, tintColor, { missing: btn._qfMissing });
            }
        );
    }

    _getOverlayAlpha() {
        return Math.max(0, Math.min(this._settings.get_int(OVERLAY_OPACITY_KEY), 100)) / 100;
    }

    _syncOverlayStyle() {
        if (!this._overlay)
            return;

        this._overlay.set_style(`background-color: rgba(8, 10, 14, ${this._getOverlayAlpha()});`);
    }

    // ── Radial petal menu ───────────────────────────────────────────

    _createPetalButton(folder, sx, sy) {
        const btn = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            style_class: 'qf-petal',
            width: BUTTON_SIZE,
            height: BUTTON_SIZE,
            x: sx,
            y: sy,
            reactive: false,
            can_focus: false,
            opacity: 0,
        });
        btn.set_pivot_point(0.5, 0.5);
        btn.set_scale(0.72, 0.72);

        const label = new St.Label({
            text: folder.label,
            style_class: 'qf-petal-label',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
            opacity: 0,
        });

        const clutterText = label.clutter_text;
        clutterText.set_line_wrap(true);
        clutterText.set_line_wrap_mode(imports.gi.Pango.WrapMode.WORD_CHAR);
        clutterText.set_ellipsize(imports.gi.Pango.EllipsizeMode.END);

        btn.add_child(label);

        btn._qfStartX = sx;
        btn._qfStartY = sy;
        btn._qfLabel = label;
        btn._qfTintColor = folder.color;
        btn._qfMissing = false;

        this._applyPetalVisualState(btn, folder.color);
        return btn;
    }

    _show() {
        if (this._isOpen) {
            this._hide();
            return;
        }

        if (this._overlay) {
            if (this._modalActive) {
                try { Main.popModal(this._overlay); } catch (_e) {}
                this._modalActive = false;
            }
            this._overlay.destroy();
            this._overlay = null;
            this._petalButtons = [];
            this._centerDot = null;
        }

        if (this._closingOverlay) {
            this._closingOverlay.remove_all_transitions();
            this._closingOverlay.destroy();
            this._closingOverlay = null;
        }

        const folders = this._getConfiguredFolders();
        if (!folders.length)
            return;

        const [cursorX, cursorY] = global.get_pointer();
        this._centerX = cursorX;
        this._centerY = cursorY;

        const monitor = Main.layoutManager.currentMonitor;

        this._overlay = new St.Widget({
            reactive: true,
            x: monitor.x,
            y: monitor.y,
            width: monitor.width,
            height: monitor.height,
            style_class: 'qf-overlay',
            opacity: 0,
        });

        this._syncOverlayStyle();

        this._overlay.connect('button-press-event', (actor, event) => {
            if (event.get_source() !== actor)
                return Clutter.EVENT_PROPAGATE;

            this._hide();
            return Clutter.EVENT_STOP;
        });

        this._overlay.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._hide();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        Main.layoutManager.uiGroup.add_child(this._overlay);

        try {
            this._modalActive = Main.pushModal(this._overlay, {
                actionMode: Shell.ActionMode.ALL,
            });
        } catch (e) {
            log(`Quick Folders: pushModal failed: ${e.message}`);
        }

        const cx = cursorX - monitor.x;
        const cy = cursorY - monitor.y;

        this._centerDot = new St.Widget({
            style_class: 'qf-center-dot',
            width: CENTER_DOT_SIZE,
            height: CENTER_DOT_SIZE,
            x: cx - CENTER_DOT_SIZE / 2,
            y: cy - CENTER_DOT_SIZE / 2,
            opacity: 0,
        });
        this._centerDot.set_pivot_point(0.5, 0.5);
        this._overlay.add_child(this._centerDot);

        const n = folders.length;
        const radius = this._calculateRadius(n);
        const angleStep = (2 * Math.PI) / n;
        const startAngle = -Math.PI / 2;

        this._petalButtons = [];
        const targets = [];

        for (let i = 0; i < n; i++) {
            const folder = folders[i];
            const angle = startAngle + angleStep * i;

            let sx = cx + START_RADIUS * Math.cos(angle) - BUTTON_SIZE / 2;
            let sy = cy + START_RADIUS * Math.sin(angle) - BUTTON_SIZE / 2;
            let tx = cx + radius * Math.cos(angle) - BUTTON_SIZE / 2;
            let ty = cy + radius * Math.sin(angle) - BUTTON_SIZE / 2;

            sx = Math.max(6, Math.min(monitor.width - BUTTON_SIZE - 6, sx));
            sy = Math.max(6, Math.min(monitor.height - BUTTON_SIZE - 6, sy));
            tx = Math.max(6, Math.min(monitor.width - BUTTON_SIZE - 6, tx));
            ty = Math.max(6, Math.min(monitor.height - BUTTON_SIZE - 6, ty));

            const btn = this._createPetalButton(folder, sx, sy);

            btn.connect('button-press-event', () => {
                this._hide(btn, () => this._openFolder(folder.path));
                return Clutter.EVENT_STOP;
            });

            btn.connect('enter-event', () => {
                this._applyPetalVisualState(btn, folder.color, {
                    hover: true,
                    missing: btn._qfMissing,
                });
                btn.ease({
                    scale_x: 1.06,
                    scale_y: 1.06,
                    duration: 140,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
                return Clutter.EVENT_STOP;
            });

            btn.connect('leave-event', () => {
                this._applyPetalVisualState(btn, folder.color, {
                    missing: btn._qfMissing,
                });
                btn.ease({
                    scale_x: 1.0,
                    scale_y: 1.0,
                    duration: 140,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
                return Clutter.EVENT_STOP;
            });

            this._overlay.add_child(btn);
            btn.ensure_style();
            btn._qfLabel.ensure_style();
            this._petalButtons.push(btn);
            targets.push({ sx, sy, tx, ty, label: btn._qfLabel });

            this._checkFolderExistsAsync(folder.expandedPath, btn, folder.color);
        }

        this._overlay.ease({
            opacity: 255,
            duration: ANIM_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        if (this._centerDot) {
            this._centerDot.ease({
                opacity: 255,
                scale_x: 1.5,
                scale_y: 1.5,
                duration: 220,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._centerDot) {
                        this._centerDot.ease({
                            scale_x: 1.0,
                            scale_y: 1.0,
                            duration: 220,
                            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                        });
                    }
                },
            });
        }

        for (let i = 0; i < this._petalButtons.length; i++) {
            const btn = this._petalButtons[i];
            const { tx, ty, label } = targets[i];

            btn.ease({
                x: tx,
                y: ty,
                scale_x: 1.0,
                scale_y: 1.0,
                opacity: 255,
                duration: ANIM_DURATION,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    btn.reactive = true;
                    btn.can_focus = true;
                    btn.track_hover = true;
                },
            });

            label.ease({
                opacity: 255,
                duration: ANIM_DURATION,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        this._isOpen = true;
    }

    _hide(selectedBtn = null, onClosed = null) {
        if (!this._isOpen)
            return;
        this._isOpen = false;

        const overlay = this._overlay;
        const petalButtons = this._petalButtons;
        const centerDot = this._centerDot;

        this._overlay = null;
        this._petalButtons = [];
        this._centerDot = null;

        if (this._modalActive) {
            try {
                Main.popModal(overlay);
            } catch (_e) {
            }
            this._modalActive = false;
        }

        if (overlay)
            overlay.reactive = false;
        for (const btn of petalButtons)
            btn.reactive = false;

        for (const btn of petalButtons) {
            const isSelected = btn === selectedBtn;

            btn.remove_all_transitions();
            btn._qfLabel?.remove_all_transitions();

            btn.ease({
                x: isSelected ? btn.x : btn._qfStartX,
                y: isSelected ? btn.y : btn._qfStartY,
                scale_x: isSelected ? 0.92 : 0.72,
                scale_y: isSelected ? 0.92 : 0.72,
                opacity: 0,
                duration: CLOSE_DURATION,
                mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            });

            btn._qfLabel?.ease({
                opacity: 0,
                duration: Math.round(CLOSE_DURATION * 0.6),
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        if (centerDot) {
            centerDot.ease({
                opacity: 0,
                scale_x: 0.4,
                scale_y: 0.4,
                duration: CLOSE_DURATION,
                mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            });
        }

        this._closingOverlay = overlay;

        if (overlay) {
            overlay.ease({
                opacity: 0,
                duration: CLOSE_DURATION,
                mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
                onComplete: () => {
                    if (this._closingOverlay === overlay)
                        this._closingOverlay = null;
                    overlay.destroy();
                    onClosed?.();
                },
            });
        } else {
            onClosed?.();
        }
    }

    _cleanup() {
        if (this._closingOverlay) {
            this._closingOverlay.remove_all_transitions();
            this._closingOverlay.destroy();
            this._closingOverlay = null;
        }

        if (this._overlay) {
            this._overlay.destroy();
            this._overlay = null;
        }

        this._petalButtons = [];
        this._centerDot = null;
    }

    // ── Shortcut lifecycle ──────────────────────────────────────────

    _registerKeybinding() {
        try {
            Main.wm.removeKeybinding(SHORTCUT_KEY);
        } catch (_e) {
        }

        this._keybindingAdded = false;

        const shortcuts = this._settings.get_strv(SHORTCUT_KEY).filter(Boolean);
        if (!shortcuts.length) {
            log('Quick Folders: shortcut cleared, keybinding not registered');
            return;
        }

        try {
            const added = Main.wm.addKeybinding(
                SHORTCUT_KEY,
                this._settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.ALL,
                () => {
                    log('Quick Folders: shortcut triggered');
                    this._show();
                }
            );
            this._keybindingAdded = added !== null && added !== undefined;
        } catch (err) {
            logError(err, 'Quick Folders: failed to register keybinding');
        }
    }

    // ── Lifecycle ───────────────────────────────────────────────────

    enable() {
        log('Quick Folders: enable()');
        this._settings = ExtensionUtils.getSettings(SETTINGS_SCHEMA);

        this._shortcutChangedId = this._settings.connect(`changed::${SHORTCUT_KEY}`, () => {
            this._registerKeybinding();
        });
        this._overlayOpacityChangedId = this._settings.connect(`changed::${OVERLAY_OPACITY_KEY}`, () => {
            this._syncOverlayStyle();
        });

        this._registerKeybinding();
        log(`Quick Folders: enabled (keybinding: ${this._keybindingAdded})`);
    }

    disable() {
        log('Quick Folders: disable()');

        if (this._isOpen) {
            this._isOpen = false;
            if (this._modalActive) {
                try {
                    Main.popModal(this._overlay);
                } catch (_e) {
                }
                this._modalActive = false;
            }
        }
        this._cleanup();

        if (this._shortcutChangedId) {
            this._settings?.disconnect(this._shortcutChangedId);
            this._shortcutChangedId = 0;
        }

        if (this._overlayOpacityChangedId) {
            this._settings?.disconnect(this._overlayOpacityChangedId);
            this._overlayOpacityChangedId = 0;
        }

        if (this._keybindingAdded) {
            try {
                Main.wm.removeKeybinding(SHORTCUT_KEY);
            } catch (e) {
                logError(e, 'Quick Folders: error removing keybinding');
            }
            this._keybindingAdded = false;
        }

        this._settings = null;
    }
}

let _extension = null;

function init() {
    log('Quick Folders: init()');
}

function enable() {
    if (_extension) {
        try {
            _extension.disable();
        } catch (_e) {
        }
    }

    _extension = new QuickFoldersExtension();
    _extension.enable();
}

function disable() {
    if (_extension) {
        _extension.disable();
        _extension = null;
    }
}
