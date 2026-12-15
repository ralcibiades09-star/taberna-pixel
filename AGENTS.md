# AGENTS.md — Mapa de archivos y reglas clave (Taberna Pixel)

> **Enlace canónico**: ver también **CLAUDE.md** en la raíz para directrices de estilo, arquitectura y debugging.

---

## 1. Mapa exacto de archivos (2026-12-15)

| Archivo | Responsabilidad | Puntos de depuración clave |
|---------|----------------|---------------------------|
| **server.js** | Servidor Express + Socket.io (salas, perfiles, minijuegos, RPG cooperativo) | `serverProcess.on('error')`, `/healthz`, `rooms Map`, `profiles Map`, `socketRoom Map`, logs `[WARN]`/`[ERR]` en consola |
| **src/main.js** | App principal: ciclo de vida, escenas, input, red, UI, bucle 60fps | `app.ready`, `app.scene.key`, `app.screen`, `app.fps`, `_canPlay()`, `app._debugApi()` en consola (`window.__taberna`) |
| **src/net.js** | Puente cliente⇄servidor (eventos socket, perfil, amigos, ranking, minijuegos, aventura) | `net.connected`, `net.joined`, `net.room`, `net.youId`, `net.friends`, `net.rankings`, callbacks `ack` en cada `emit` |
| **src/core/save.js** | Persistencia localStorage (perfil, mundo, RPG, misiones, buffs, mascota, limpieza) | `Save.data`, `Save.rpg()`, `Save.load()/persist()`, claves `tp_profile`, `tp_world`, `tp_rpg`, `tp_missions`, `tp_buff` |
| **src/core/audio.js** | Audio Web Audio API sintetizado (música ambiental + SFX `tone`/`noise`) | `muted`, `unlocked`, `ambient.zone`, `sfx.*`, `ctx.state`, `master.gain.value` |
| **src/core/assets.js** | Carga de manifiesto y sprites (personajes, mascotas, tiles, props, RPG) | `assets.load()`, `assets.manifest`, `assets.img(id)`, `assets.character(id)`, `assets.pet(id)` |
| **src/core/input.js** | Teclado, ratón, joystick táctil, mapeo WASD/flechas + E/Enter/Space | `input.keys`, `input.pointer`, `input.joystick`, callbacks `onTap`, `onInteract`, `onMenu`, `onChat`, `onEscape` |
| **src/core/utils.js** | Helpers: `escapeHTML`, `formatCoins`, `cssUrl`, `clamp`, `sanitizeText` | — |
| **src/core/pixelgrad.js** | Gradientes escalonados pixel-perfect (`stepped`) | `ctx.imageSmoothingEnabled = false` obligatorio |
| **src/core/daycycle.js** | Ciclo día/noche (isla) con transiciones de color y partículas | `cycle.norm`, `cycle.phase`, `cycle.tick(dt)` |
| **src/game/base-scene.js** | Clase base: cámara, mundo, remotes, burbujas, emotes, acción, partículas | `scene.view`, `scene.player`, `scene.remotes`, `scene.screenToWorld()`, `scene.doAction()` |
| **src/game/scenes/island.js** | Isla personal: cabaña, mascota, basura, cultivos, NPC, menú pausa | `scene.litterSystem`, `scene.crops`, `scene.npcs`, `scene.cabin`, `scene.petFollow` |
| **src/game/scenes/tavern.js** | Taberna multijugador: movimiento, chat, mesas, piñata, rockola, invitaciones | `scene.tables`, `scene.pinata`, `scene.jukebox`, `scene.throwSystem`, `scene.showBubble()` |
| **src/game/scenes/adventure.js** | RPG cooperativo: zonas, enemigos, jefes, cofres, equipo, forja, hotbar | `scene.zones`, `scene.enemies`, `scene.bosses`, `scene.chests`, `scene.stats`, `scene.hp`, `scene.bossBar` |
| **src/game/sprites.js** | Dibujo de personajes, mascotas, emotes, equipo, partículas (canvas 2D) | `drawCharacter()`, `drawPet()`, `drawEmote()`, `drawGear()`, `ctx.imageSmoothingEnabled = false` |
| **src/game/terrain.js** | Tiles de suelo, colisiones, decoración, minimapa | `terrain.draw()`, `terrain.collides()`, `terrain.minimap()` |
| **src/game/litter.js** | Sistema de basura/reciclaje en isla (spawn, recogida, XP limpieza) | `litterSystem.spawn()`, `litterSystem.items`, `scene.collectLitter()` |
| **src/game/particles.js** | Partículas: polvo, chispas, corazones, números de daño, flotantes | `particles.spawn()`, `particles.update(dt)`, `particles.render(ctx)` |
| **src/ui/ui.js** | UI completa: HUD, menús, modales, inventario, forja, mapa, mascota, amigos, ranking | `ui.modalOpen`, `ui.chatOpen`, `ui._bindEls()`, `ui.refreshStats()`, `ui.syncRpgHud()`, `ui.toast()` |
| **src/ui/backdrop.js** | Fondo animado menú principal (velas, polvo, partículas) | `backdrop.start()`, `backdrop.stop()`, `backdrop.render()` |
| **src/ui/minigames.js** | Overlays de minijuegos: carrera, duelo, tableros (C4, RPS, BJ, Impostor, etc.) | `minigames.race`, `minigames.duel`, `minigames.boards[game]`, `minigames.isOpen` |
| **src/shared/constants.js** | Constantes compartidas: límites, spawns, colores, emotes, buffs, throw | `MAX_PLAYERS`, `TAVERN`, `ADVENTURE`, `RACE`, `DUEL`, `BOARD`, `EMOTE_IDS`, `BUFF_DEFS` |
| **src/shared/rpg.js** | Definición RPG: zonas, enemigos, jefes, equipo, rarezas, materiales, fórmulas | `RPG_ZONES`, `RPG_ENEMIES`, `RPG_BOSSES`, `RPG_GEAR`, `RPG_RARITIES`, `MATERIALS`, `playerStats()` |
| **src/shared/social.js** | Social: buffs de comida, menú barra, throwables, jukebox, mascotas, ranuras | `BUFF_DEFS`, `BAR_MENU`, `THROW_DEFS`, `JUKEBOX_TRACKS`, `buffForFood()` |
| **scripts/verify.mjs** | Test E2E Playwright (94 pruebas): boot, perfil, isla, taberna, aventura, minijuegos, PWA | `makeUser()`, `measureFps()`, `step()`, capturas en `scripts/verify-shots/` (borrar tras probar) |
| **scripts/build-assets.mjs** | Genera sprites/atlas desde fuentes PNG (usa pngjs, sharp opcional) | `node scripts/build-assets.mjs [--keep-raw]` |
| **vite.config.js** | Config Vite + **vite-plugin-pwa** (manifest, SW, icons, installable app) | `build: target es2020, assetsInlineLimit: 0`, plugin `VitePWA({ manifest, workbox, registerType })` |
| **index.html** | Entrada: `#game-canvas`, `#boot`, `#creator`, `#menu`, `#game`, HUD, modales, joystick | `<link rel="manifest">`, `<meta name="theme-color">`, `<script type="module" src="/src/main.js">` |
| **render.yaml** | Despliegue Render: build `npm run build`, start `npm run start`, health check `/healthz` | `PORT` env, `TP_DATA_DIR` persistente |

---

## 2. Dónde depurar cada tipo de error

| Tipo | Dónde buscar primero | Comando / consola útil |
|------|---------------------|------------------------|
| **Carga de assets** | `src/core/assets.js` → `assets.load()` | `app.assets.manifest` en `window.__taberna` |
| **Perfil / localStorage** | `src/core/save.js` → `Save.load()` | `Save.data` en `window.__taberna` |
| **Conexión / salas** | `src/net.js` → `socket.on('connect')` | `net.connected`, `net.joined`, `net.roomCode` |
| **Estado de sala (jugadores, mesas)** | `server.js` → `roomPayload()`, `tableList()` | `room.players`, `room.race`, `room.duel`, `room.boards` |
| **Minijuegos (race, duel, boards)** | `server.js` + `src/ui/minigames.js` | `minigames.race.open`, `minigames.duel.open`, `minigames.boards[game]` |
| **Aventura / RPG** | `src/game/scenes/adventure.js` + `src/shared/rpg.js` | `scene.zone`, `scene.enemies`, `scene.bossBar`, `scene.stats` |
| **Dibujo / sprites** | `src/game/sprites.js` → `drawCharacter()`, `drawPet()` | `ctx.imageSmoothingEnabled` **debe ser `false`** |
| **Audio / SFX** | `src/core/audio.js` → `sfx.*`, `setAmbient()` | `muted`, `unlocked`, `ambient.zone`, `ctx.state` |
| **UI / HUD / modales** | `src/ui/ui.js` → `ui.modalOpen`, `ui.chatOpen` | `ui.toast()`, `ui.refreshStats()`, `ui.syncRpgHud()` |
| **E2E / verificaciones** | `scripts/verify.mjs` → `step()`, `makeUser()` | `npm run verify`, capturas en `scripts/verify-shots/` |

---

## 3. Reglas clave (no negociables)

1. **`public/assets/` es intocable** — contiene fuentes PNG crudas; **no borrar, no mover, no renombrar**. Los assets procesados salen a `dist/assets/` vía `vite build`.
2. **`vite build` siempre pasa** — el pipeline genera `dist/` listo para producción (Render, PWA, SW). Ejecutar antes de cualquier deploy o verify.
3. **`ctx.imageSmoothingEnabled = false` obligatorio** — en **todos** los canvas 2D (sprites, minimapa, preview, world map, partículas). Ver `sprites.js`, `ui.js` (preview, minimap), `backdrop.js`.
4. **`scripts/verify-shots/` se borra tras probar** — carpeta temporal de capturas Playwright. `npm run verify` la crea; al terminar: `rm -rf scripts/verify-shots`.
5. **Perfil persistente = `Save.data.profile`** — nunca mutar directo; usar `Save.setProfile()`, `Save.addCoins()`, `Save.setBuff()`, `Save.equipGear()`.
6. **RPG autoritativo en servidor** — `server.js` resuelve daño, cofres, jefes, XP; cliente solo renderiza y envía acciones (`rpg:action`).
7. **Mute global** — `Save.data.muted` controla `setMuted()` en `audio.js`; botón en HUD (`#sound-btn`) sincroniza con `ui.syncSound()`.
8. **PWA instalable** — `vite-plugin-pwa` genera `manifest.webmanifest` + `sw.js`; configurar `name`, `short_name`, `display: 'standalone'`, `theme_color`, `background_color`, icons 192/512.
9. **Sonidos retro con zzfx** — `< 1 KB` cada efecto; wrapper en `src/core/sound.js` que expone `sfxRetro.coin()`, `sfxRetro.chest()`, `sfxRetro.sword()`, `sfxRetro.ui()` + botón mute en HUD.
10. **Commits atómicos y mensajes claros** — una feature/fix por commit; `feat:`, `fix:`, `chore:`, `docs:`.

---

## 4. Flujo de trabajo estándar

```bash
# Desarrollo
npm run dev          # server.js --dev + Vite HMR en :5173

# Build producción (siempre antes de verify/deploy)
npm run build        # vite build → dist/

# Verificación E2E (94 tests, 0 fallos)
npm run verify       # levanta server en :3217, corre Playwright
rm -rf scripts/verify-shots   # ← OBLIGATORIO al terminar

# Deploy Render
git push origin main # render.yaml usa build + start scripts
```

---

## 5. API de depuración en consola (`window.__taberna`)

```js
// Estado rápido
__taberna.ready           // boolean
__taberna.fps             // number
__taberna.screen          // 'boot'|'creator'|'menu'|'game'
__taberna.scene           // escena actual
__taberna.zone            // 'island'|'tavern'|'adventure'
__taberna.coins           // number
__taberna.petLevel        // number
__taberna.cleanLevel      // number
__taberna.profile         // objeto perfil
__taberna.profileId       // 'TP-XXXX'
__taberna.buff            // buff activo o null
__taberna.roomCode        // 'ABCD' o null
__taberna.roomPublic      // boolean
__taberna.youId           // socket.id local
__taberna.room            // room state completo
__taberna.rpg             // Save.rpg() snapshot
__taberna.rpgStats        // playerStats()
__taberna.hp / __taberna.maxHp
__taberna.rpgZone         // zona actual aventura
__taberna.rpgEnemies      // array enemigos vivos
__taberna.rpgBosses       // array jefes vivos
__taberna.rpgChests       // array cofres
__taberna.rpgBossBar      // boss UI state

// Acciones rápidas
__taberna.enterIsland()
__taberna.startAdventure(coop=true)
__taberna.enterAdventureSolo()
__taberna.exitAdventure(target='island')
__taberna.rpgAttack()
__taberna.rpgDash()
__taberna.rpgSkill()
__taberna.rpgHeal()
__taberna.openRpgMap()
__taberna.openRpgEquipment()
__taberna.openRpgInventory()
__taberna.equipGear(id)
__taberna.unequipGear(slot)
__taberna.sellRpgGear(uid)
__taberna.assignHotbar(slot, entry)
__taberna.clearHotbarSlot(slot)
__taberna.useRpgQuickSlot(index)
__taberna.forgeGear(slot)
__taberna.addGear(id)
__taberna.damageRpgEnemy(id, amount)
__taberna.damageRpgBoss(id, amount)
__taberna.wakeRpgBoss(id)
__taberna.openRpgChest(id)
__taberna.setRpgLevel(level)
__taberna.leaveToMenu()
__taberna.setCycle(n)
__taberna.sendEmote(id)
__taberna.openMissions()
__taberna.openTavernDialog()
__taberna.openFriends()
__taberna.openRanking()
__taberna.openProfileCard()
__taberna.openBar()
__taberna.openJukebox()
__taberna.createRoom()
__taberna.publicTavern()
__taberna.joinRoom(code)
__taberna.openShop()
__taberna.openInventory()
__taberna.invite(id, game)
__taberna.inviteToGame(id, game)
__taberna.openTableLobby(game)
__taberna.teleport(x, y)
__taberna.spawnLitter(type, x, y)
__taberna.cleanLitter(id)
__taberna.joinBoard(game, bet)
__taberna.boardStart(game)
__taberna.boardBot(game)
__taberna.boardReady(ready)
__taberna.raceBot()
__taberna.duelQueue()
__taberna.duelBot()
__taberna.duelReady(ready)
__taberna.duelStart()
__taberna.duelUnqueue()
__taberna.gameInvite(id, game)
__taberna.respondGameInvite(id, accept)
__taberna.c4Drop(col)
__taberna.rpsChoose(choice)
__taberna.bjHit()
__taberna.bjStand()
__taberna.impostorClue(text)
__taberna.impostorVote(id)
__taberna.liarsDiceBid(count, face)
__taberna.liarsDiceCall()
__taberna.pixelDrawingStroke(points, color, size)
__taberna.pixelDrawingGuess(text)
__taberna.barrelRainMove(x, y)
__taberna.useBuff(id)
__taberna.throwAt(id, kind)
__taberna.pinataHit()
__taberna.pinataCall()
__taberna.setJukebox(track)
__taberna.friendRequest(id)
__taberna.friendRespond(id, accept)
__taberna.friendSearch(id)
__taberna.friendGift(id)
__taberna.getProfile(id)
__taberna.getRanking()
__taberna.syncProfile()
```