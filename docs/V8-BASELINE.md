# V8 approved visual baseline

Approved build: `fc7a433bf386`; local stable Git tag: `v8-visual-stable-20261103`; snapshot commit: `aa4aa75a7416bea99d82cecb018d5f920482ed92`.

The root HTML/CSS/JavaScript/vendor/assets files are byte-identical to the approved V8 static directory; see `v8-static-sha256.json`. Current rendering is the luxe scene, with hidden maintenance controls. Do not redesign architecture, characters, lighting or layouts without explicit approval.

No browser exports, user-edited members/tasks/layouts, credentials, old backups, machine launch agents or historical sync scripts are included. Fresh origins initialize the application's built-in demo defaults and V8 migration; existing browser data remains origin-local.

Asset provenance remains in assets/*/ORIGIN.txt. GLB files are preserved as supplied. The optional Blender authoring projects are retained in the owner's local stable backup, not required to serve or edit the runtime scene.
