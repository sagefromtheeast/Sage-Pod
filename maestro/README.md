# Release smoke test

`smoke.yaml` drives the real Android app through what native changes most
often break: launching, the five tabs, a podcast link, subscribing,
streaming, the mini player and Now Playing's transport. It doesn't need an
extra EAS build: run it on the internal-track build before promoting it.

```bash
# once: https://maestro.mobile.dev (curl -fsSL "https://get.maestro.mobile.dev" | bash)
adb devices                     # a phone with the internal-track build installed
maestro test maestro/smoke.yaml
```

It clears the app's data first, so use a test phone or a second user
profile, not the phone with your own library.

**Still by hand** (Maestro can't reach them reliably), from `TASKS.md`'s
"On device" list: lock-screen and notification controls (skip amounts,
Next), the home-screen widget, unplugging headphones, skip silence and
volume boost, swipes and queue drag.

**Release gate:** promote a build only when this passes and the "On device"
items for the phase are ticked in `TASKS.md`. Any change to `modules/`,
`plugins/`, `patches/` or the Expo SDK needs both.

The flow was written from the app's accessibility labels and hasn't been run
on a device yet; adjust a step if a label differs on the first run.
