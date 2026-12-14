# Taberna Pixel

**Sala de juegos social multijugador en tiempo real con estética HD Pixel Art.**
Una isla propia, una taberna de pueblo, mascotas que suben de nivel y seis minijuegos en vivo. PC y móvil. Lista para Render.

## Novedades · taberna pública, perfiles, amigos, buffs y fiesta

- **Multijugador total + Taberna Pública:** los seis juegos (Carrera de Mascotas, Duelo de Reflejos, El Impostor, Conecta 4 Rápido, Piedra/Papel/Tijera/Hechizo y Blackjack) tienen cola abierta, invitación directa y **bot de reserva a los 10 segundos** si nadie se sienta. El botón **Taberna Pública** hace matchmaking automático junto a la sala privada de 4 letras.
- **Perfiles públicos `#TP-XXXX`:** ID persistente, nombre, título, bio, personaje, mascota y estadísticas reales (victorias, partidas, nivel y monedas). La **Carta de Perfil** pixel art se abre tocando a cualquier jugador o desde el menú.
- **Amigos y ranking:** búsqueda por `#TP-XXXX` o nombre, solicitudes con aceptar/rechazar, lista de amigos en línea con **Unirse / Invitar a jugar / Visitar su Isla** y regalo diario de 20 monedas. El **Ranking Global Top 10** vive en un tablón interactivo dentro de la taberna.
- **Comidas con poderes sincronizados (20–45 s):** café/picante → turbo con estela de fuego; pastel/carne → gigante y x2 monedas al limpiar; leche/fruta → mini; bebida de taberna → mareado con burbujas; comida dorada → aura de suerte x2. Funcionan desde la despensa y desde la barra, y toda la sala ve el efecto.
- **Eventos de sala:** pastelazos y tomatazos con trayectoria y mancha, **piñata cooperativa** de monedas cada pocos minutos en el centro, y **rockola** con cuatro canciones que cambian la música para todos.
- **Verificación de dos usuarios en paralelo:** perfiles, amistad, ranking, buffs compartidos, piñata, rockola, pastelazos, matchmaking público y bot de mesa, todo a ~60 FPS y sin errores de consola.

## Novedades · mundo HD 64×64, colisiones y limpieza

- **Texturas HD de 64×64:** tiles, muebles, árboles, mascotas y personajes se generan a 4× con bisel, sombreado de contacto, grano de material y contornos nítidos. `TILE_SIZE = 64` y `imageSmoothingEnabled = false` en isla, cabaña y taberna. El agua es procedural y sin costuras; el césped usa variantes espejadas para evitar la repetición.
- **Colisiones sólidas reales:** hitboxes circulares/AABB con subpasos y deslizamiento suave contra paredes, agua, vallas, árboles, barra, chimenea, mesas de juego y todos los muebles colocados. Jugador, mascota y gallinas no atraviesan objetos sólidos.
- **Limpieza y recogida:** hojas secas y ramas en la isla, jarras y manchas en la taberna, monedas sueltas y objetos perdidos. Aparecen periódicamente, se limpian con barrido animado y partículas, dan monedas, experiencia de limpieza y progreso en la misión diaria «Barrido del día».
- **Verificación ampliada:** Playwright comprueba colisiones y deslizamiento, limpieza en escritorio y táctil en móvil, y FPS en ambas zonas.

## Novedades anteriores · capa HD Pixel UI y vida diaria

- **Interfaz RPG pixelada:** marcos de madera oscura con dorado biselado, botones con presión táctil, tarjetas de tienda/mochila, chat y HUD rediseñados. Tipografía Jersey 10 para titulares y números, Karla para lectura.
- **Ciclo ambiental vivo:** Día → Atardecer → Noche estrellada → Amanecer. El agua tiene destellos animados, la hierba y las flores se mecen al pasar, las chimeneas echan humo pixelado y de noche brillan ventanas, antorchas y luciérnagas.
- **Emotes y Corona del Campeón:** barra rápida de 6 emotes pixelados sincronizados en vivo con la sala. El último ganador de cualquier minijuego luce una corona dorada sobre la cabeza.
- **Misiones diarias:** tres encargos rotativos cada día con recompensas en monedas, progreso persistente y panel dedicado en el menú, el HUD y la pausa.
- **Audio retro WebAudio:** música ambiental sintetizada de isla/taberna, pasos, monedas, comida, emotes y victoria. Botón de silencio en el HUD y en la pausa.


![Taberna Pixel](https://img.shields.io/badge/pixel%20art-HD-E9A73C) ![Vite](https://img.shields.io/badge/Vite-6-646CFF) ![Express](https://img.shields.io/badge/Express-4-2B2033) ![Socket.io](https://img.shields.io/badge/Socket.io-4-9C3B4B)

## Lo que hay dentro

### Zona 1 · Mi Mundito (isla y cabaña)

- Isla personal con cabaña, huerto cercado, gallinero, puesto de la mercader, cofre diario y animalitos del bosque.
- Tu personaje camina con su mascota. La mascota te sigue, se sienta, recibe caricias y comida, y sube de nivel con un bonus de velocidad para las carreras.
- Huerto de 4 parcelas ampliable hasta 8. Siembra, espera, cosecha monedas. Las parcelas bloqueadas se ven atadas con cuerdas.
- Tienda con muebles clásicos y del nuevo pack de interiores (calderos, pociones, cristales, libreros, mesas, alfombras, antorchas, faroles y árboles), además de 6 mejoras permanentes.
- 64 comidas y bebidas de FreePixelFood: se compran en la pestaña «Comida» y alimentan a la mascota con corazones extra. Muchas activan **buffs de poder** (turbo, gigante, mini, mareado o suerte) que se comparten en la taberna.
- Coloca muebles comprados en la isla o en la cabaña, recógelos y vuelve a colocarlos. El inventario y las mejoras se guardan en `localStorage`.
- **Carta de perfil y amigos:** tu personaje tiene ID `#TP-XXXX`, título, bio y estadísticas. Desde el menú puedes abrir tu carta, buscar amigos por ID y ver el ranking global.
- Iluminación cálida dinámica, sombras proyectadas, polvo dorado, luciérnagas, hojas cayendo y polvo de pasos con `imageSmoothingEnabled = false`.
- La cabaña tiene cama, mesa, sillas, chimenea, reloj, plantas y cofre. Se entra y se sale por la puerta.

### Zona 2 · La Taberna Central (hub multijugador)

- **Taberna Pública** con matchmaking automático o **sala privada de 4 letras**. Hasta 8 jugadores con sus mascotas.
- Sincronización en vivo de posición, dirección, animación, personaje, mascota, buffs, en línea, manchas de pastel y eventos de sala.
- Chat con burbujas sobre la cabeza, registro de conversación y frases rápidas.
- Invitaciones directas tocando a otro jugador o desde la lista de gente: duelo o carrera. Si nadie entra en 10 s, un bot ocupa la mesa.
- **Carrera de Mascotas** (2–8 jugadores): lobby con listos, cuenta atrás, pista, toques para correr, clasificación y monedas. Las mascotas miran siempre hacia la meta.
- **Duelo de Reflejos / Desenfunde** (2 jugadores, mejor de 3): señal secreta, reacción, salidas en falso y marcador en vivo. Cola abierta y bot de reserva.
- **Conecta 4 Rápido** (2 jugadores): turnos de 20 segundos, tablero compartido y apuesta opcional.
- **Piedra, Papel, Tijera o Hechizo** (2 jugadores): cartas ilustradas al mejor de 3, con hechizo que vence a piedra y tijera, y papel que lo absorbe.
- **Blackjack / 21 del Tabernero** (1–6 jugadores): todos contra Rufián, con pedir carta, plantarse y pagos según la apuesta.
- **El Impostor de la Taberna** (3–12 jugadores): categorías variadas, palabra secreta, pistas por turno y votación para mandar a alguien al calabozo.
- **Barra con Rufián:** carta de comidas y bebidas con poderes (café, picante, pastel, carne, leche, fruta, bebida de taberna y comida dorada).
- **Eventos:** piñata cooperativa, pastelazos/tomatazos y rockola con cuatro canciones. El tablón del Ranking Global Top 10 y la Carta de Perfil se abren tocando el mundo.
- Todos los minijuegos son server-authoritative, aceptan apuestas opcionales y calculan recompensas y victorias reales para el ranking.

## Controles

| Acción | PC | Móvil |
| --- | --- | --- |
| Mover | `WASD` / flechas / clic en el suelo | Joystick virtual |
| Interactuar | `E` o `Espacio` | Botón grande de acción |
| Chat | `Enter` o botón Chat | Botón Chat |
| Emotes rápidos | `1`–`6` o barra de emotes | Barra de emotes |
| Silenciar audio | Botón ♫ del HUD | Botón ♫ del HUD |
| Menú / pausa | `M` o botón ☰ / `Esc` | Botón ☰ |
| Correr en la carrera | `Espacio` o botón | Botón `¡CORRE!` |
| Desenvainar | `Espacio` o botón | Botón / toque |

El canvas usa `imageSmoothingEnabled = false` y texturas de 64 px por tile (3.5× en la isla de escritorio, 3× en interiores, 2× en la isla móvil y 3× en interiores móviles). El HUD es DOM para que el texto sea legible en cualquier pantalla.

## Stack

- **Vite** (cliente vanilla ES modules, sin framework) + **canvas 2D**.
- **Express** para servir `dist/` y el health check `/healthz`.
- **Socket.io** con salas, snapshots a 15 Hz, inputs a 20 Hz y lógica autoritativa de minijuegos.
- **pngjs** para el pipeline de assets.
- **Playwright** para la verificación end-to-end.
- Sin base de datos: el progreso de la isla vive en el navegador. Las salas son efímeras.

## Arrancar en local

```bash
npm install
npm run dev        # Vite middleware + Socket.io en http://localhost:3000
```

Para producción:

```bash
npm run build      # recorta assets, genera manifest y compila Vite
npm start          # Express + Socket.io en http://localhost:3000
```

### Scripts

| Script | Qué hace |
| --- | --- |
| `npm run dev` | Servidor único con Vite en middleware mode. |
| `npm run build` | Pipeline de assets (borra `raw/`) + pase HD 64×64 + build de Vite. |
| `npm run build:hd` | Regenera texturas HD desde `.asset-cache/original/`. |
| `npm start` | Servidor de producción sobre `dist/`. |
| `npm run assets:inspect` | Vuelve a recortar assets **conservando** `public/assets/raw/`. |
| `npm run verify` | Suite Playwright de escritorio y móvil. |

## Pipeline de assets

`scripts/build-assets.mjs` lee los paquetes originales de `public/assets/raw/`:

```text
public/assets/raw/
├── personajes/            # Mini* (Outline y Without outline) + .aseprite
├── mascotas/Cats Download/
└── mundo/Sprout Lands - Sprites - Basic pack/
```

El script:

1. Recorta `Basic Charakter Spritesheet` y genera **8 recolores** con paletas propias + retratos cuadrados.
2. Normaliza los gatos del pack de Cats a **4 direcciones × 8 frames** (caminar + reposo) y crea retratos de perfil.
3. Normaliza pollo y vaca de Sprout Lands a 4 direcciones × 8 frames, con volteo horneado para la izquierda.
4. Recorta muebles, cofres, cultivos, bioma, árboles, vallas, puente, gallinero y casa.
5. Usa los Mini* como **criaturas del bosque** ambientales, con sprite limpio y retrato.
6. Genera props originales con la paleta de Sprout Lands: mesas, mesa de cartas, barra, chimenea, fuego animado, lámpara, barriles, cajas, puesto, cartel, pista de baile, alfombras, moneda, suelo de madera/piedra y tablones.
7. Exporta `public/assets/manifest.json` con personajes, mascotas, criaturas, objetos, tienda y mejoras.
8. Borra `public/assets/raw/` para que el repo pese poco. Si no existe `raw/`, conserva los assets ya generados.

Después, `scripts/build-hd-assets.mjs` guarda una copia del arte base en `.asset-cache/original/` y genera el pase HD:

- escala ×4 con bisel, sombreado, grano y motas de material;
- césped procedural con briznas y autotile central;
- agua animada de 4 frames sin costuras;
- personajes recortados y reempaquetados en celdas de 128 px (4× el detalle original) sin perder la alineación de los pies;
- mascotas a celdas de 64×64 y criaturas a 4×;
- `manifest.json` actualizado con `tileSize: 64`, `texScale` y los nuevos tamaños.

> Guarda una copia de los paquetes originales fuera del repo. El pipeline no vuelve a descargarlos. **`public/assets/` generado sí debe ir en el repositorio** (es lo que se despliega); `public/assets/raw/` y `.asset-cache/` están en `.gitignore`.

## Estructura

```text
.
├── index.html
├── server.js                 # Express, Socket.io, salas y minijuegos
├── vite.config.js
├── render.yaml
├── scripts/
│   ├── build-assets.mjs      # pipeline pngjs
│   ├── build-hd-assets.mjs   # pase HD 64×64 (bisel, agua y césped procedurales)
│   └── verify.mjs            # verificación Playwright
├── public/
│   ├── fonts/                # Jersey 10 + Karla self-hosted
│   └── assets/               # sprites, props y manifest.json
├── src/
│   ├── main.js               # app, flujo de pantallas, bucle
│   ├── net.js                # puente Socket.io
│   ├── styles.css
│   ├── core/                 # assets, save, audio, input, utils
│   ├── game/
│   │   ├── base-scene.js     # movimiento, colisiones, barrido y limpieza
│   │   ├── terrain.js        # suelos 4× y utilidades de mapa
│   │   ├── sprites.js        # dibujo HD de personajes/mascotas/criaturas
│   │   ├── litter.js         # hojas, jarras, manchas, monedas y objetos perdidos
│   │   ├── particles.js
│   │   └── scenes/island.js, tavern.js
│   ├── shared/constants.js   # constantes compartidas con el servidor
│   ├── shared/social.js      # buffs, carta de barra, rockola y lanzamientos
│   └── ui/                   # UI, diorama de menú, minijuegos
├── data/                     # perfiles, amigos y ranking (generado, en .gitignore)
└── dist/                     # generado por npm run build
```

## Multijugador: eventos principales

Cliente → servidor: `profile:register`, `profile:sync`, `profile:get`, `friend:request`, `friend:respond`, `friend:search`, `friend:gift`, `ranking:get`, `room:create`, `room:public`, `room:join`, `room:leave`, `room:move`, `room:chat`, `invite:send`, `invite:respond`, `race:join`, `race:ready`, `race:start`, `race:tap`, `race:leave`, `race:bot`, `duel:press`, `duel:leave`, `duel:queue`, `duel:bot`, `board:join`, `board:start`, `board:bot`, `buff:use`, `throw:send`, `pinata:hit`, `pinata:call`, `jukebox:set`.

Servidor → cliente: `profile:me`, `friend:state`, `friend:request`, `friend:accepted`, `gift:received`, `ranking:update`, `room:entered`, `room:state`, `room:chat`, `room:notice`, `room:error`, `invite:new`, `invite:sent`, `invite:declined`, `invite:expired`, `race:state`, `duel:state`, `board:state`, `buff:set`, `throw:land`, `pinata:spawn`, `pinata:hit`, `pinata:break`, `jukebox:set`.

El servidor valida límites, sanea texto, limita la tasa de chat, taps, buffs y lanzamientos, expulsa a los jugadores al desconectarse, transfiere el anfitrión y limpia salas y timers. Los perfiles, amigos y ranking se guardan en `data/profiles.json` (`TP_DATA_DIR` permite usar otra carpeta). Los minijuegos se resuelven en el servidor (progreso de carrera, señales, reacciones, turnos, bots y marcadores).

## Despliegue en Render

El repo incluye `render.yaml`:

```yaml
buildCommand: npm install --include=dev && npm run build
startCommand: npm start
healthCheckPath: /healthz
```

Socket.io viaja por el mismo origen que Express. No hace falta configurar CORS ni un servicio aparte. Define `PORT` automáticamente Render.

## Verificación

```bash
npm run build
npm run verify
```

La suite levanta su propio servidor, abre Chromium y comprueba:

- creación de carta, menú y entrada a Mi Mundito;
- colisiones contra árboles, agua, barra y mesas, incluido el deslizamiento diagonal;
- limpieza de hojas secas en la isla y jarras en la taberna: monedas, XP de limpieza, partículas y misión diaria;
- orientación de personajes y mascotas: filas izquierda/derecha correctas y dirección al pulsar flechas;
- FPS de la isla y de la taberna (≈60 fps en la ejecución de referencia);
- cosecha, compra de mejora y mueble, inventario de mejoras, subida de nivel de mascota, compra de comida y alimentación con corazones, colocación de muebles clásicos y nuevos;
- sala privada de 4 letras, segundo jugador, sincronización de movimiento, chat con burbuja y clic sobre un jugador;
- duelo de reflejos, carrera de mascotas, Conecta 4, RPS Hechizo, Blackjack e Impostor completos, con apuestas y recompensas;
- **dos usuarios en paralelo:** carta de perfil `#TP-XXXX`, título y bio editables, solicitud de amistad por ID, amigos en línea, ranking global con victorias reales, buffs compartidos, piñata cooperativa, rockola y pastelazos;
- **Taberna Pública** con matchmaking y una mesa de Conecta 4 que se cubre automáticamente con un bot a los 10 segundos;
- móvil: menú sin desbordes, joystick funcional, limpieza tocando la pantalla, colisión con árboles, taberna a zoom 3, chat, multijugador, un juego de mesa a 60 FPS y dirección del personaje;
- ausencia de errores de consola y capturas en `scripts/verify-shots/`.

Requisitos de la verificación: `npx playwright install chromium` o un Chromium del sistema en `CHROMIUM=/ruta/a/chromium`.

## Créditos y licencias

Este proyecto usa paquetes de itch.io del usuario. **No se redistribuye ningún paquete original**: solo sprites recortados y normalizados dentro del juego.

- **Sprout Lands – Basic pack** por **Cup Nooble**. Personajes, tilesets, muebles, cultivos, animales y casa. Crédito requerido: *Assets – From: Sprout Lands – By: Cup Nooble*. Licencia del paquete: uso en proyectos no comerciales; no NFTs ni entrenamiento de IA; no redistribuir el paquete original. [cupnooble.carrd.co](https://cupnooble.carrd.co)
- **Cats Download**: pack de gatos pixel art de itch.io, usado para las mascotas.
- **Minifolks Forest Animals**: pack de animalitos de itch.io, usado para las criaturas del bosque.
- **Props originales y recoloridos** de personajes: creados para Taberna Pixel con la paleta de Sprout Lands.
- **Jersey 10** y **Karla**: Google Fonts, SIL Open Font License.

Consulta [`CREDITS.md`](CREDITS.md) para el detalle.

---

Hecho para jugar con amigos, con calma y con una mascota al lado.
