'use strict';

imports.gi.versions.Adw = '1';
imports.gi.versions.Gtk = '4.0';

const { Adw, Gdk, Gio, GLib, Gtk } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;

const SETTINGS_SCHEMA = 'org.gnome.shell.extensions.quickfolders';
const SHORTCUT_KEY = 'shortcut';
const FOLDER_COUNT_KEY = 'folder-count';
const OVERLAY_OPACITY_KEY = 'overlay-opacity';
const MAX_FOLDER_SLOTS = 20;

const TINT_PRESETS = [
    ['Blue', '#3584e4'],
    ['Green', '#2ec27e'],
    ['Yellow', '#f5c211'],
    ['Orange', '#e66100'],
    ['Red', '#c01c28'],
    ['Teal', '#0f9b8e'],
    ['Purple', '#9141ac'],
];

let _cssInstalled = false;

function init() {
    Adw.init();
    _syncPrefsTheme();
    _ensurePrefsCss();
}

function _syncPrefsTheme() {
    const interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const gtkTheme = interfaceSettings.get_string('gtk-theme') || '';
    const prefersDark = gtkTheme.toLowerCase().includes('dark');

    if (Adw.StyleManager) {
        Adw.StyleManager.get_default().set_color_scheme(
            prefersDark ? Adw.ColorScheme.FORCE_DARK : Adw.ColorScheme.DEFAULT
        );
    }
}

function _ensurePrefsCss() {
    if (_cssInstalled)
        return;

    const provider = new Gtk.CssProvider();
    provider.load_from_data(`
        .qf-prefs-root {
            padding-bottom: 28px;
        }

        .qf-card,
        .qf-folder-card {
            background-color: @card_bg_color;
            color: @card_fg_color;
            border: 1px solid alpha(@window_fg_color, 0.12);
            border-radius: 18px;
            padding-top: 20px;
            padding-right: 20px;
            padding-bottom: 26px;
            padding-left: 20px;
        }

        .qf-section-title {
            color: @card_fg_color;
            font-size: 16px;
            font-weight: 700;
        }

        .qf-folder-title {
            color: @card_fg_color;
            font-size: 15px;
            font-weight: 700;
        }

        .qf-folder-subtitle {
            color: alpha(@card_fg_color, 0.68);
            font-size: 12px;
        }

        .qf-record-button {
            min-height: 72px;
            padding: 14px 20px;
            border-radius: 18px;
            border: 1px solid alpha(@window_fg_color, 0.12);
            background: @view_bg_color;
            color: @view_fg_color;
        }

        .qf-record-button:hover {
            background: alpha(@accent_bg_color, 0.12);
            border-color: alpha(@accent_bg_color, 0.42);
        }

        .qf-record-button.recording {
            background: alpha(@accent_bg_color, 0.18);
            border-color: alpha(@accent_bg_color, 0.64);
        }

        .qf-record-status {
            color: alpha(@window_fg_color, 0.68);
            font-size: 12px;
        }

        .qf-body {
            color: alpha(@window_fg_color, 0.78);
            font-size: 13px;
        }

        .qf-title {
            color: @window_fg_color;
            font-size: 18px;
            font-weight: 800;
        }

        entry.qf-entry {
            min-height: 38px;
            padding-left: 10px;
            padding-right: 10px;
            border-radius: 12px;
        }

        button.qf-browse-button,
        button.qf-clear-button {
            border-radius: 12px;
            min-height: 38px;
            padding-left: 14px;
            padding-right: 14px;
        }

        button.qf-swatch {
            min-width: 36px;
            min-height: 36px;
            padding: 0;
            margin: 0;
            border-radius: 999px;
            border: none;
            background: transparent;
            box-shadow: none;
            transition: none;
        }

        button.qf-swatch:hover {
            background: alpha(@accent_bg_color, 0.12);
        }

        button.qf-swatch:focus-visible {
            outline: 2px solid @accent_bg_color;
            outline-offset: 2px;
        }

        .qf-swatch-visual {
            min-width: 28px;
            min-height: 28px;
        }

        .qf-swatch-row {
            margin-top: 2px;
        }

        .qf-preview-chip {
            padding: 6px 10px;
            border-radius: 999px;
            background-color: @view_bg_color;
            border: 1px solid alpha(@window_fg_color, 0.12);
        }

        .qf-preview-text {
            color: @view_fg_color;
            font-size: 12px;
            font-weight: 600;
        }

        button.qf-remove-button {
            min-width: 28px;
            min-height: 28px;
            padding: 4px;
            border-radius: 999px;
        }

        button.qf-add-button {
            padding: 10px 18px;
            border-radius: 999px;
        }

        scale.qf-scale {
            margin-top: 4px;
        }

        .qf-scale-value {
            color: @window_fg_color;
            font-size: 12px;
            font-weight: 700;
        }
    `, -1);

    Gtk.StyleContext.add_provider_for_display(
        Gdk.Display.get_default(),
        provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
    );

    _cssInstalled = true;
}

function _getShortcutAccel(settings) {
    const strv = settings.get_strv(SHORTCUT_KEY);
    return strv.length > 0 ? strv[0] : '';
}

function _isModifierKey(keyval) {
    return [
        Gdk.KEY_Shift_L,
        Gdk.KEY_Shift_R,
        Gdk.KEY_Control_L,
        Gdk.KEY_Control_R,
        Gdk.KEY_Alt_L,
        Gdk.KEY_Alt_R,
        Gdk.KEY_Meta_L,
        Gdk.KEY_Meta_R,
        Gdk.KEY_Super_L,
        Gdk.KEY_Super_R,
        Gdk.KEY_Hyper_L,
        Gdk.KEY_Hyper_R,
        Gdk.KEY_ISO_Level3_Shift,
        Gdk.KEY_ISO_Level5_Shift,
    ].includes(keyval);
}

function _normalizeShortcut(keyval, state) {
    const mask = state & Gtk.accelerator_get_default_mod_mask();

    if (_isModifierKey(keyval))
        return { accelerator: null, reason: 'modifier-only' };

    if (mask === 0)
        return { accelerator: null, reason: 'missing-modifier' };

    const accelerator = Gtk.accelerator_name(keyval, mask);
    if (!accelerator)
        return { accelerator: null, reason: 'invalid' };

    const [success, parsedKey, parsedMods] = Gtk.accelerator_parse(accelerator);
    if (!success || !Gtk.accelerator_valid(parsedKey, parsedMods))
        return { accelerator: null, reason: 'invalid' };

    return { accelerator, reason: null };
}

function _hexToRgba(hex) {
    const rgba = new Gdk.RGBA();
    if (!hex || !rgba.parse(hex))
        rgba.parse('#6b7280');
    return rgba;
}

function _setColorButtonHex(button, hex) {
    button.set_rgba(_hexToRgba(hex));
}

function _rgbaToHex(rgba) {
    return '#' +
        Math.round(rgba.red * 255).toString(16).padStart(2, '0') +
        Math.round(rgba.green * 255).toString(16).padStart(2, '0') +
        Math.round(rgba.blue * 255).toString(16).padStart(2, '0');
}

function _applyWidgetCss(widget, css) {
    const provider = new Gtk.CssProvider();
    provider.load_from_data(css, -1);
    widget.get_style_context().add_provider(
        provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
    );
}

function _createSwatchVisual(hex, size = 28) {
    const area = new Gtk.DrawingArea({
        content_width: size,
        content_height: size,
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
    });
    area.add_css_class('qf-swatch-visual');
    area.set_draw_func((_area, cr, width, height) => {
        const rgba = _hexToRgba(hex);
        const radius = Math.max(0, Math.min(width, height) / 2 - 1.5);

        cr.setSourceRGBA(rgba.red, rgba.green, rgba.blue, 1.0);
        cr.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
        cr.fillPreserve();

        cr.setLineWidth(1.5);
        cr.setSourceRGBA(1, 1, 1, 0.18);
        cr.stroke();
    });
    return area;
}

function _formatFolderSubtitle(settings, index) {
    const name = settings.get_string(`name-${index}`).trim();
    const path = settings.get_string(`path-${index}`).trim();
    if (name && path)
        return path;
    if (path)
        return path;
    return 'Not configured';
}

function _buildShortcutEditor(settings) {
    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 14,
    });
    card.add_css_class('qf-card');

    const title = new Gtk.Label({
        label: 'Shortcut',
        xalign: 0,
    });
    title.add_css_class('qf-section-title');

    const shortcutLabel = new Gtk.ShortcutLabel({
        accelerator: _getShortcutAccel(settings),
        disabled_text: 'Click to set',
        halign: Gtk.Align.CENTER,
    });
    shortcutLabel.add_css_class('qf-title');

    const statusLabel = new Gtk.Label({
        label: '',
        wrap: true,
        xalign: 0.5,
        justify: Gtk.Justification.CENTER,
    });
    statusLabel.add_css_class('qf-record-status');

    const buttonContent = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        margin_top: 10,
        margin_bottom: 10,
        margin_start: 10,
        margin_end: 10,
        halign: Gtk.Align.CENTER,
        valign: Gtk.Align.CENTER,
    });
    buttonContent.append(shortcutLabel);
    buttonContent.append(statusLabel);

    const recordButton = new Gtk.Button({
        child: buttonContent,
        hexpand: true,
        focus_on_click: true,
    });
    recordButton.add_css_class('qf-record-button');

    let recording = false;

    const syncStatus = (message = null) => {
        const currentAccel = _getShortcutAccel(settings);
        shortcutLabel.set_accelerator(currentAccel);

        if (message) {
            statusLabel.set_text(message);
            return;
        }

        if (recording) {
            statusLabel.set_text('Press a key combo\u2026');
            return;
        }

        statusLabel.set_text(currentAccel
            ? Gtk.accelerator_get_label(...Gtk.accelerator_parse(currentAccel).slice(1))
            : 'Not set');
    };

    const setRecording = value => {
        recording = value;
        if (recording) {
            recordButton.add_css_class('recording');
            recordButton.grab_focus();
        } else {
            recordButton.remove_css_class('recording');
        }
        syncStatus();
    };

    const keyController = new Gtk.EventControllerKey();
    keyController.connect('key-pressed', (_ctrl, keyval, _keycode, state) => {
        if (!recording)
            return false;

        if (keyval === Gdk.KEY_Escape) {
            setRecording(false);
            return true;
        }

        if (keyval === Gdk.KEY_BackSpace) {
            settings.set_strv(SHORTCUT_KEY, []);
            setRecording(false);
            return true;
        }

        const { accelerator, reason } = _normalizeShortcut(keyval, state);
        if (!accelerator) {
            if (reason === 'modifier-only')
                syncStatus('Now press a key with the modifier');
            else
                syncStatus('Add a modifier (Ctrl, Alt, Super, Shift)');
            return true;
        }

        settings.set_strv(SHORTCUT_KEY, [accelerator]);
        setRecording(false);
        return true;
    });
    recordButton.add_controller(keyController);

    recordButton.connect('clicked', () => {
        setRecording(!recording);
    });

    settings.connect(`changed::${SHORTCUT_KEY}`, () => {
        if (!recording)
            syncStatus();
    });

    card.append(title);
    card.append(recordButton);

    syncStatus();
    return card;
}

function _buildDimmingControl(settings) {
    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 10,
    });
    card.add_css_class('qf-card');

    const heading = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12,
    });

    const title = new Gtk.Label({
        label: 'Backdrop dim',
        xalign: 0,
        hexpand: true,
    });
    title.add_css_class('qf-section-title');

    const valueLabel = new Gtk.Label({
        xalign: 1,
    });
    valueLabel.add_css_class('qf-scale-value');

    const subtitle = new Gtk.Label({
        label: 'How much the screen dims when the menu opens. Updates live if the menu is already open.',
        xalign: 0,
        wrap: true,
    });
    subtitle.add_css_class('qf-body');

    const adjustment = new Gtk.Adjustment({
        lower: 0,
        upper: 80,
        step_increment: 1,
        page_increment: 5,
        value: settings.get_int(OVERLAY_OPACITY_KEY),
    });

    const scale = new Gtk.Scale({
        orientation: Gtk.Orientation.HORIZONTAL,
        adjustment,
        draw_value: false,
        digits: 0,
        hexpand: true,
    });
    scale.add_css_class('qf-scale');

    const syncScaleValue = () => {
        valueLabel.set_text(`${Math.round(adjustment.get_value())}%`);
    };

    adjustment.connect('value-changed', () => {
        const current = Math.round(adjustment.get_value());
        if (settings.get_int(OVERLAY_OPACITY_KEY) !== current)
            settings.set_int(OVERLAY_OPACITY_KEY, current);
        syncScaleValue();
    });

    settings.connect(`changed::${OVERLAY_OPACITY_KEY}`, () => {
        const current = settings.get_int(OVERLAY_OPACITY_KEY);
        if (Math.round(adjustment.get_value()) !== current)
            adjustment.set_value(current);
        syncScaleValue();
    });

    heading.append(title);
    heading.append(valueLabel);

    card.append(heading);
    card.append(subtitle);
    card.append(scale);
    syncScaleValue();
    return card;
}

function _openFolderChooser(settings, index, widget) {
    const dialog = new Gtk.FileDialog({
        title: `Select folder ${index}`,
    });

    const currentPath = settings.get_string(`path-${index}`).trim();
    if (currentPath) {
        const expanded = currentPath.startsWith('~/')
            ? GLib.build_filenamev([GLib.get_home_dir(), currentPath.slice(2)])
            : currentPath;
        if (GLib.file_test(expanded, GLib.FileTest.IS_DIR))
            dialog.set_initial_folder(Gio.File.new_for_path(expanded));
    }

    const root = widget.get_root();
    dialog.select_folder(root, null, (dlg, result) => {
        try {
            const folder = dlg.select_folder_finish(result);
            if (folder)
                settings.set_string(`path-${index}`, folder.get_path());
        } catch (e) {
            if (!e.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                logError(e, 'Quick Folders: folder chooser error');
        }
    });
}

function _createTintSwatch(hex, label, onClick) {
    const button = new Gtk.Button({
        tooltip_text: label,
        child: _createSwatchVisual(hex),
        focus_on_click: false,
        valign: Gtk.Align.CENTER,
    });
    button.add_css_class('qf-swatch');
    button.set_has_frame(false);
    button.connect('clicked', onClick);
    return button;
}

function _removeFolderAt(settings, index, count) {
    for (let i = index; i < count; i++) {
        settings.set_string(`name-${i}`, settings.get_string(`name-${i + 1}`));
        settings.set_string(`path-${i}`, settings.get_string(`path-${i + 1}`));
        settings.set_string(`color-${i}`, settings.get_string(`color-${i + 1}`));
    }
    settings.set_string(`name-${count}`, '');
    settings.set_string(`path-${count}`, '');
    settings.set_string(`color-${count}`, '');
    settings.set_int(FOLDER_COUNT_KEY, count - 1);
}

function _createFolderCard(settings, index, currentCount) {
    const card = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 16,
    });
    card.add_css_class('qf-folder-card');

    const header = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12,
        hexpand: true,
    });

    const titleBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 4,
        hexpand: true,
    });

    const title = new Gtk.Label({
        label: `Folder ${index}`,
        xalign: 0,
    });
    title.add_css_class('qf-folder-title');

    const subtitle = new Gtk.Label({
        label: _formatFolderSubtitle(settings, index),
        wrap: true,
        xalign: 0,
    });
    subtitle.add_css_class('qf-folder-subtitle');

    titleBox.append(title);
    titleBox.append(subtitle);

    const previewDot = new Gtk.DrawingArea({
        content_width: 14,
        content_height: 14,
        valign: Gtk.Align.CENTER,
    });
    previewDot.set_draw_func((_area, cr, width, height) => {
        const rgba = _hexToRgba(settings.get_string(`color-${index}`));
        cr.setSourceRGBA(rgba.red, rgba.green, rgba.blue, 1.0);
        cr.arc(width / 2, height / 2, Math.min(width, height) / 2, 0, Math.PI * 2);
        cr.fill();
    });

    const previewChip = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        valign: Gtk.Align.CENTER,
    });
    previewChip.add_css_class('qf-preview-chip');
    previewChip.append(previewDot);

    const removeButton = new Gtk.Button({
        icon_name: 'user-trash-symbolic',
        tooltip_text: 'Remove folder',
        valign: Gtk.Align.CENTER,
    });
    removeButton.add_css_class('flat');
    removeButton.add_css_class('qf-remove-button');
    removeButton.connect('clicked', () => {
        _removeFolderAt(settings, index, currentCount);
    });

    header.append(titleBox);
    header.append(previewChip);
    header.append(removeButton);

    const grid = new Gtk.Grid({
        column_spacing: 12,
        row_spacing: 10,
        hexpand: true,
    });

    const nameLabel = new Gtk.Label({
        label: 'Name',
        halign: Gtk.Align.START,
        valign: Gtk.Align.CENTER,
    });
    nameLabel.add_css_class('qf-body');

    const nameEntry = new Gtk.Entry({
        placeholder_text: 'Display name',
        hexpand: true,
    });
    nameEntry.add_css_class('qf-entry');
    settings.bind(`name-${index}`, nameEntry, 'text', Gio.SettingsBindFlags.DEFAULT);

    const pathLabel = new Gtk.Label({
        label: 'Path',
        halign: Gtk.Align.START,
        valign: Gtk.Align.CENTER,
    });
    pathLabel.add_css_class('qf-body');

    const pathEntry = new Gtk.Entry({
        placeholder_text: '~/path',
        hexpand: true,
    });
    pathEntry.add_css_class('qf-entry');
    settings.bind(`path-${index}`, pathEntry, 'text', Gio.SettingsBindFlags.DEFAULT);

    const browseButton = new Gtk.Button({
        label: 'Browse\u2026',
        valign: Gtk.Align.CENTER,
    });
    browseButton.add_css_class('qf-browse-button');
    browseButton.connect('clicked', () => {
        _openFolderChooser(settings, index, browseButton);
    });

    const tintLabel = new Gtk.Label({
        label: 'Tint',
        halign: Gtk.Align.START,
        valign: Gtk.Align.CENTER,
    });
    tintLabel.add_css_class('qf-body');

    const tintBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        hexpand: true,
    });

    const tintControls = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
    });

    const colorButton = new Gtk.ColorButton({
        use_alpha: false,
        title: `Tint color for folder ${index}`,
        valign: Gtk.Align.CENTER,
    });
    _setColorButtonHex(colorButton, settings.get_string(`color-${index}`));
    colorButton.connect('color-set', () => {
        settings.set_string(`color-${index}`, _rgbaToHex(colorButton.get_rgba()));
        previewDot.queue_draw();
    });

    const clearButton = new Gtk.Button({
        icon_name: 'edit-clear-symbolic',
        tooltip_text: 'Clear tint',
        valign: Gtk.Align.CENTER,
    });
    clearButton.add_css_class('qf-clear-button');
    clearButton.connect('clicked', () => {
        settings.set_string(`color-${index}`, '');
        _setColorButtonHex(colorButton, '');
        previewDot.queue_draw();
    });

    tintControls.append(colorButton);
    tintControls.append(clearButton);

    const presetRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
    });
    presetRow.add_css_class('qf-swatch-row');

    for (const [label, hex] of TINT_PRESETS) {
        presetRow.append(_createTintSwatch(hex, label, () => {
            settings.set_string(`color-${index}`, hex);
            _setColorButtonHex(colorButton, hex);
            previewDot.queue_draw();
        }));
    }

    tintBox.append(tintControls);
    tintBox.append(presetRow);

    grid.attach(nameLabel, 0, 0, 1, 1);
    grid.attach(nameEntry, 1, 0, 2, 1);
    grid.attach(pathLabel, 0, 1, 1, 1);
    grid.attach(pathEntry, 1, 1, 1, 1);
    grid.attach(browseButton, 2, 1, 1, 1);
    grid.attach(tintLabel, 0, 2, 1, 1);
    grid.attach(tintBox, 1, 2, 2, 1);

    const syncSubtitle = () => {
        subtitle.set_text(_formatFolderSubtitle(settings, index));
    };

    const subscriptions = [
        settings.connect(`changed::name-${index}`, syncSubtitle),
        settings.connect(`changed::path-${index}`, syncSubtitle),
        settings.connect(`changed::color-${index}`, () => {
            _setColorButtonHex(colorButton, settings.get_string(`color-${index}`));
            previewDot.queue_draw();
        }),
    ];

    card.connect('destroy', () => {
        for (const id of subscriptions) {
            try { settings.disconnect(id); } catch (_e) {}
        }
    });

    card.append(header);
    card.append(grid);
    return card;
}

function _clearChildren(container) {
    let child = container.get_first_child();
    while (child) {
        container.remove(child);
        child = container.get_first_child();
    }
}

function buildPrefsWidget() {
    const settings = ExtensionUtils.getSettings(SETTINGS_SCHEMA);

    const scrolled = new Gtk.ScrolledWindow({
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        min_content_width: 760,
        min_content_height: 560,
    });

    const clamp = new Adw.Clamp({
        maximum_size: 980,
        tightening_threshold: 680,
        margin_top: 18,
        margin_bottom: 18,
        margin_start: 18,
        margin_end: 18,
    });

    const content = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 18,
    });
    content.add_css_class('qf-prefs-root');

    content.append(_buildShortcutEditor(settings));
    content.append(_buildDimmingControl(settings));

    const foldersContainer = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 18,
    });
    content.append(foldersContainer);

    const addButton = new Gtk.Button({
        halign: Gtk.Align.CENTER,
        child: new Adw.ButtonContent({
            icon_name: 'list-add-symbolic',
            label: 'Add Folder',
        }),
    });
    addButton.add_css_class('suggested-action');
    addButton.add_css_class('qf-add-button');
    addButton.connect('clicked', () => {
        const count = settings.get_int(FOLDER_COUNT_KEY);
        if (count < MAX_FOLDER_SLOTS)
            settings.set_int(FOLDER_COUNT_KEY, count + 1);
    });
    content.append(addButton);

    const rebuild = () => {
        _clearChildren(foldersContainer);

        const count = Math.min(settings.get_int(FOLDER_COUNT_KEY), MAX_FOLDER_SLOTS);
        for (let i = 1; i <= count; i++)
            foldersContainer.append(_createFolderCard(settings, i, count));

        addButton.set_sensitive(count < MAX_FOLDER_SLOTS);
    };

    settings.connect(`changed::${FOLDER_COUNT_KEY}`, rebuild);
    rebuild();

    clamp.set_child(content);
    scrolled.set_child(clamp);
    return scrolled;
}
