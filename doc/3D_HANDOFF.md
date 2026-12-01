# Webserv 3D scene handoff

This describes the browser demo in commit `6d5551c`. I own server management on the 42 Webserv project. [CODEX_HANDOFF.md](CODEX_HANDOFF.md) covers the earlier listener, connection, and poll-loop work.

Keep demo work under `www/` and use the dedicated demo config. Preserve both the active and commented-out model and camera settings unless I ask to move them.

## Run the demo

From the repository root, build `sr` if needed and launch Webserv.

```sh
make
./sr www/intro.conf
```

Open [the 3D intro](http://127.0.0.1:8088/intro/). Click the CRT to zoom in and use the tester. In the current demo, press **Esc** to return to the wide shot with the same page open.

[The demo config](www/intro.conf) maps `/intro/` to `www/intro/` and `/assets/` to `www/assets/` on port 8088. That listener also serves the existing Quick tests dashboard at `/`, Manual test at `/manual.html`, and the catalog, uploads, and CGI fixtures. The iframe loads `/` on the same origin as the intro. The config also serves the Intra tester on 8080 and the secondary listener on 8089. If the checkout moves and you use the Intra CGI cases, update the absolute `.bla` helper path to point to the checkout's `test/cgi_tester`.

The browser gets Three.js r170, GLTFLoader, and its dependencies from the [vendored modules](www/intro/vendor/) served by Webserv. They run directly in the browser using the import map. The 3D scene uses WebGL 2 and falls back to the dashboard if the room cannot load.

## Current scene

- A server rack and CRT sit on a dark concrete floor against a black backdrop. The rack's green emissive mask turns on during the intro. Six downward-facing spotlights line up with the lower LED banks and cast green onto the floor. The CRT casts a softer white light.
- The live tester is already on the screen when the room appears. One iframe stays mounted across the wide view, the camera move, and the close-up. The iframe accepts normal mouse, keyboard, and scroll input once the camera settles.
- The overlay projects the screen mesh's four corners into a CSS `matrix3d` transform and uses the projected perimeter to round and clip the display to the glass. A shallow displacement filter bends the page near the edges. Keep that effect small so visible controls stay close to their native hit areas.
- The tester's own `#ff3200` accents and `#141414` background come from the existing UI. The preview uses a pixel ratio of 1 and renders while the rack starts or the camera moves. Once settled, it redraws on demand, including on resize.

## Where to make changes

| What | Where |
| --- | --- |
| Model positions and starting view | `MODEL_LAYOUT` and `ROOM_CAMERA` near the top of [room.js](www/intro/room.js). `height` applies uniform scale and `yaw` rotates the model about the vertical axis. |
| Close-up framing and screen fit | `ServerRoom.resize()` computes the front-facing pose. `getScreenPerimeter()` and `getDisplayProjection()` fit the iframe to the actual CRT opening. [room.js](www/intro/room.js) |
| Floor and lights | `furnish()`, `addRackLights()`, and `ServerRoom.draw()`. [room.js](www/intro/room.js) |
| Input and animation | `boot()`, `enterConsole()`, `leaveConsole()`, and `positionDisplay()`. [intro.js](www/intro/intro.js) |
| Curvature strength and screen styling | `createCurvatureMap()` generates the map. The `crt-curvature` filter sets the displacement scale. [intro.js](www/intro/intro.js) · [index.html](www/intro/index.html) · [intro.css](www/intro/intro.css) |

## Assets and credits

| Asset | How it is used |
| --- | --- |
| [server.glb](www/assets/server.glb) | 449 KiB and 6,512 triangles. The `Server_Body_Placeable_0` mesh has the `Placeable` material and original emissive mask. The mask keeps the LED pixels green under the CRT's light. |
| [retro_crt_tv.glb](www/assets/retro_crt_tv.glb) | 3.80 MiB and 3,149 triangles. `Object_7` supplies the screen outline and click target. `Object_9` supplies the transparent glass. |
| [Concrete012 1K pack](www/assets/Concrete012_1K-PNG/) | The floor uses the `_Color.png` and `_NormalGL.png` maps with a matte material. Together these two maps add about 7.3 MiB. |

The GLBs include their textures and load with GLTFLoader alone.

- Server by MRowa. The scene animates its original emissive mask. [Model](https://sketchfab.com/3d-models/server-0516ceb2490949428011679fb8bacb0d) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- Retro Crt Tv by meipal. The scene replaces the screen artwork with the live Webserv site. [Model](https://sketchfab.com/3d-models/retro-crt-tv-d3025abdf2b64882bf60f207b2042a5c) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Monitor by portgl16. The scene recolors the casing and displays the live site on the screen. [Model](https://sketchfab.com/3d-models/monitor-9f6f9018f14a4dbea1ad1aea0ce89e7c) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Office Table by Konstantin Koretskyi. The scene uses opaque table surfaces and cutouts for the bolt decals. [Model](https://sketchfab.com/3d-models/office-table-2e298de5176540f8bdf5633842604806) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- [Three.js r170 MIT license](../www/Our_Site/intro/vendor/LICENSE.txt)

## Verification and open performance check

The automated browser check exercised the wide shot, the projected screen during zoom, the same iframe surviving the transition, resize, returning to the room, and reduced-motion keyboard entry at 390×844. It also verified clicking, typing, wheel scrolling, and sending `GET /catalog/sample.txt` from inside the CRT. The manual tester showed `200 OK` and the expected 41-byte fixture.

In the latest accelerated headless Chrome 156 check at 1440×900, the machine had an i5-10500, about 8 GB RAM, and an AMD NAVI14 GPU using Mesa. The room assets loaded in about 879 ms, the CRT was clickable after about 1.6 s, and the camera move took about 857 ms with 52 animation frames. Nearby runs of the same projection produced about 40–43 frames. The automated runs used temporary loopback ports.

The code commit describes the preview as laggy, so profile the browser where that lag is visible. Record the GPU renderer, viewport, an uncached load, and a few repeat camera moves. The page records `webserv:load-models` for GLBs and floor maps, `webserv:console-ready`, and `webserv:camera-move` in DevTools. Aim for roughly 33 ms per frame or better during the move and check that rendering settles to idle afterward.

For a manual smoke test, open **Manual test** from inside the CRT, send `GET /catalog/sample.txt`, and inspect the status and body. Check the scene on its own when measuring frame time.
