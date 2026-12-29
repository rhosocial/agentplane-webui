# three.js CDN

The 3D Copilot page (`demo/chat-copilot-three.html`) loads three.js from a CDN
through an import map. This is the only external resource on the page: styles,
fonts, catalogues and every other module stay local.

Version: **three 0.169.0 (r169)**. Bump it in one place - the import map - and
re-check `examples/jsm/controls/OrbitControls.js` for API changes.

## Default: npmmirror (China-reachable)

```json
{
  "imports": {
    "three": "https://registry.npmmirror.com/three/0.169.0/files/build/three.module.js",
    "three/addons/": "https://registry.npmmirror.com/three/0.169.0/files/examples/jsm/"
  }
}
```

## Switch to jsDelivr

```json
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/"
  }
}
```

## Switch to unpkg

```json
{
  "imports": {
    "three": "https://unpkg.com/three@0.169.0/build/three.module.js",
    "three/addons/": "https://unpkg.com/three@0.169.0/examples/jsm/"
  }
}
```

Keep both keys: `three` and `three/addons/` (with the trailing slash). The
addons import `three` by bare specifier, so the first mapping is what makes
`OrbitControls.js` resolve.

## Offline behaviour

`webgl-viewport.js` is imported dynamically. If the CDN is unreachable the
import rejects and the page falls back to the Canvas 2D preview in
`viewport.js`, with the renderer line under the viewport saying so. The rest of
the editor - scene tree, inspector, effect stack, timeline, chat - works
unchanged.
