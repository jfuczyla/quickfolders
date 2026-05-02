# Quick Folders

Quick Folders is a GNOME Shell extension that opens a radial folder launcher at
the mouse pointer. Configure your favorite folders, press the shortcut, and pick
the destination from the overlay.

## Features

- Radial launcher for up to 20 folders
- Configurable global shortcut
- Custom display names and color tints per folder
- Adjustable backdrop dimming
- Preferences UI built with GTK 4 and libadwaita

## Requirements

- GNOME Shell 40
- GTK 4 and libadwaita for the preferences window
- `glib-compile-schemas`

## Install From Source

```sh
./install.sh
```

Then reload GNOME Shell if needed and enable the extension:

```sh
gnome-extensions enable quickfolders@local
```

On X11, press `Alt+F2`, enter `r`, and press Enter to reload GNOME Shell. On
Wayland, log out and back in.

## Package

Create a distributable extension zip:

```sh
./package.sh
```

The package will be written to `dist/quickfolders@local.shell-extension.zip`.

## Development

The GSettings schema lives in `schemas/`. Compiled schemas are generated during
install and packaging, so `schemas/gschemas.compiled` is intentionally not kept
in source control.

## License

Quick Folders is released under the MIT License. See [LICENSE](LICENSE).
