# VOLM Voice para Windows y Linux

Mónica en Windows y Linux. Dices «Mónica», le hablas en español y te contesta con su propia voz. El cerebro es el mismo agente de [OpenClaw](https://github.com/openclaw/openclaw) que en el Mac.

Todo el audio se procesa en tu ordenador: el reconocimiento de voz y la voz de Mónica funcionan sin conexión. Lo que le pides sale hacia el modelo que tenga configurado OpenClaw.

<p align="center"><img src="../docs/monica.gif" width="560" alt="Mónica escucha «¿qué tiempo hace en Sevilla?», consulta la web y contesta en subtítulos; después prepara un correo y pregunta «¿Lo envío?»"></p>

## Requisitos

### Windows

- Windows 10 (1809) o Windows 11, de 64 bits.
- **OpenClaw**. Si no lo tienes, Mónica lo instala desde su ventana [Cerebro](#cerebro-openclaw-y-el-modelo). Si ya lo tienes, lo encuentra solo:
  - Instalado en Windows, con `openclaw` en el PATH (por ejemplo, con `npm install -g openclaw`).
  - Instalado dentro de **WSL**, con `openclaw` en el PATH de tu shell de Linux.
- Micrófono permitido para apps de escritorio: Configuración › Privacidad y seguridad › Micrófono.
- Unos 500 MB libres. En el primer arranque Mónica descarga el reconocimiento de voz (124 MB) y su voz (123 MB) en `%LOCALAPPDATA%\VOLM Voice\models`. Si tu usuario de Windows tiene tildes o eñes en el nombre, van a `C:\ProgramData\VOLM Voice\models`, porque las librerías de voz pueden no abrir esas rutas.

### Linux

- Ubuntu 22.04 o posterior, Debian 12 o cualquier distribución que instale paquetes `.deb`, en x64 o ARM64.
- **OpenClaw**. Si no lo tienes, Mónica lo instala en `~/.openclaw` desde su ventana [Cerebro](#cerebro-openclaw-y-el-modelo). Si ya lo tienes, lo busca en el PATH, `~/.openclaw/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.npm-global/bin` y `~/.volta/bin`. En otro sitio (por ejemplo, con nvm), pon la ruta en Ajustes › OpenClaw › Comando.
- Un escritorio con compositor (GNOME, KDE…) para que la isla sea transparente, y la extensión AppIndicator en GNOME para ver el icono de la bandeja.
- Unos 500 MB libres. Los modelos se descargan en `~/.local/share/volm-voice/models`.

La tecla para hablar solo funciona en Windows. En Linux se habla diciendo «Mónica» o con «Hablar con Mónica» en la bandeja. Tampoco hay «Abrir al iniciar sesión»: añade `volm-voice` a las aplicaciones de inicio de tu escritorio.

## Instalación

Descarga el instalador de la [última versión](https://github.com/danielcaceresinvest/monica-ia/releases/latest). Los cambios de cada versión están en el [CHANGELOG](../CHANGELOG.md).

### Windows

Abre `VOLM-Voice-<versión>-setup.exe`. Se instala para tu usuario, sin pedir permisos de administrador, y deja un acceso en el menú Inicio. El instalador no está firmado: la primera vez Windows SmartScreen avisa; pulsa «Más información» y «Ejecutar de todas formas».

Para desinstalar, ve a Configuración › Aplicaciones. Los modelos se quedan en `%LOCALAPPDATA%\VOLM Voice\models` y los ajustes en `%APPDATA%\VOLM Voice`; bórralos a mano si no vas a volver a usar Mónica.

### Linux

```bash
sudo apt install ./VOLM-Voice-<versión>-amd64.deb   # o el de arm64
volm-voice
```

Queda en el menú de aplicaciones como VOLM Voice, y registra los enlaces `volm-voice://`. Para desinstalar: `sudo apt remove volm-voice`. Los ajustes están en `~/.config/VOLM Voice` y los modelos en `~/.local/share/volm-voice`.

### Actualizaciones

Mónica consulta GitHub al rato de arrancar y después una vez al día. Si hay una versión publicada más nueva, avisa con una notificación y con «Instalar Mónica X.Y.Z…» en la bandeja. También se puede buscar a mano: bandeja › Buscar actualizaciones…

La ventana muestra las novedades y, con **Descargar e instalar**:

1. Descarga el instalador de este sistema desde la versión de GitHub.
2. Comprueba su SHA256 contra el `SHA256SUMS.txt` de la versión. Si no coincide, lo borra y no instala nada.
3. Lo instala:
   - **Windows**: instalador en silencio; Mónica se cierra y el instalador la vuelve a abrir.
   - **Linux**: `pkexec apt-get install`, que pide tu contraseña en una ventana; después Mónica se reinicia. Si no puede, abre el `.deb` para que lo instales tú.

Solo se descargan archivos de las versiones de este repositorio. Se desactiva en Ajustes › General › Buscar versiones nuevas.

## Cerebro: OpenClaw y el modelo

Mónica oye y habla en tu ordenador, pero para pensar usa un modelo de IA a través de OpenClaw. La ventana **Cerebro de Mónica** (bandeja › Cerebro de Mónica…, o Ajustes › OpenClaw) lo prepara todo:

- **Si no tienes OpenClaw**, lo instala con su instalador oficial: en macOS y Linux, `install-cli.sh`, sin permisos de administrador y dentro de `~/.openclaw`; en Windows, `install.ps1`. Se abre sola al arrancar si Mónica no encuentra OpenClaw.
- **Todo es gratis.** La pantalla principal tiene un botón, **Entrar con OpenRouter**, y no hay que copiar ni pegar claves.

<p align="center"><img src="docs/cerebro.png" width="520" alt="La ventana Cerebro de Mónica con el botón Entrar con OpenRouter"></p>

Se abre OpenRouter en el navegador; creas una cuenta gratis o entras con la tuya. OpenRouter le da a Mónica una clave, que va directa a OpenClaw sin que la veas. Mónica hace una pregunta corta a sus modelos gratis preferidos, en orden, y se queda con el primero que contesta. Deja otros dos de reserva por si ese falla. Para cambiar de modelo, bandeja › **Modelo**: salen los recomendados, «Automático» (el que esté libre en cada pregunta) y, en «Más modelos gratis», los demás de OpenRouter. Mónica comprueba que el nuevo contesta y te dice en voz alta con cuál piensa; la prueba gasta una petición.

Mientras espera al navegador, la ventana ofrece abrir otra vez la página de inicio de sesión y un botón **Cancelar**.

**El límite**: OpenRouter da 50 peticiones gratis al día y 20 por minuto a cada cuenta. Una pregunta sencilla gasta una; si Mónica busca algo o usa otras herramientas, gasta varias. Cuando se acaban, Mónica te dice que no le ha llegado respuesta. Los proveedores gratuitos pueden guardar lo que preguntas.

En **Avanzado** hay otras tres opciones, también gratis:

| Cerebro | Coste | Qué necesitas |
| --- | --- | --- |
| En tu ordenador (Ollama) | Gratis, sin límite, y nada sale de tu ordenador | [Ollama](https://ollama.com/download) con un modelo descargado y un equipo con bastante memoria |
| Groq | Cuota gratuita | Una clave de Groq. Muy rápido, va bien para hablar |
| Google Gemini | Cuota gratuita | Una clave de Google AI Studio. En el plan gratis, Google puede usar lo que preguntas |

Si ya tenías OpenClaw con otro modelo, por ejemplo uno de pago, Mónica lo sigue usando hasta que elijas uno de estos.

La primera vez, Mónica hace la configuración inicial de OpenClaw (Gateway local como servicio) y te pide aceptar su aviso: el agente puede leer y cambiar archivos y ejecutar órdenes en tu ordenador. Las claves y los inicios de sesión se guardan en OpenClaw, nunca en la configuración de Mónica; las claves se le pasan por la entrada estándar, no en la línea de órdenes. Los modelos gratis suelen usar peor las herramientas (correo, agenda, web) y tardan más en contestar.

Si OpenClaw no consigue instalar su servicio, la ventana dice por qué y Mónica lo vuelve a intentar con `openclaw gateway install` la próxima vez que pulses un botón. En Linux, el caso más común es que otros usuarios puedan escribir en `~/.config/systemd/user`: si esa carpeta es tuya, `chmod go-w ~/.config/systemd/user` (sin `-R` ni `sudo`) y vuelve a pulsar el botón.

## Uso

- «Mónica, ¿qué tiempo hace en Sevilla?»: la palabra de activación y la pregunta pueden ir juntas.
- Tras la respuesta hay unos segundos para seguir hablando sin repetir su nombre.
- «Mónica, cállate» la interrumpe. «Gracias, Mónica» cierra la conversación.
- Mientras habláis, una isla negra flota bajo el borde superior de la pantalla. Si prefieres que cuelgue del borde, como un notch, cámbialo en Ajustes › Forma. Se ilumina desde abajo: plateada cuando hablas tú, azul cuando habla ella. Dentro aparece lo que has dicho, lo que contesta y lo que está haciendo («Con tu correo», «Consultando la web»). Un clic en la isla la pone a escuchar, envía lo que llevas dicho o la para.
- En Ajustes › Voz eliges su voz y su personalidad: la de siempre o «Paisa coqueta», que te habla de vos y te dice «papi».
- Si Mónica pide confirmación («¿Lo envío?»), la isla enseña una tarjeta con «No» y «Sí, hazlo». También puedes contestar en voz alta.
- Antes de eliminar algo, Mónica te pregunta, y lo que apruebas va a la papelera ([cómo funciona](../README.md#no-borra-nada-sin-preguntarte)). Las unidades de red y las memorias USB no tienen papelera en Windows: ahí no borra.
- Icono de la bandeja: un clic, y te escucha. Con el botón derecho se abre el menú: pausar la escucha, mantener una tecla para hablar, abrir al iniciar sesión, modo clase, reconectar con OpenClaw, ajustes y registro.
- **Modo clase**: una ventana grande que se ilumina con la voz, con subtítulos para proyectar. Un clic en la luz, y te escucha. Doble clic o F11 para pantalla completa; espacio para hablar.

  <img src="docs/modo-clase.png" width="560" alt="Modo clase: la ventana iluminada desde abajo y la respuesta de Mónica en subtítulos">
- Abrir la app otra vez desde el menú Inicio también la pone a escuchar.

Opciones de arranque: `--demo` recorre todos los estados sin micrófono ni OpenClaw; `--stage` abre el modo clase.

## Configuración

Casi todo se cambia en **Ajustes…** (menú de la bandeja) y se aplica al momento. Por debajo está `%APPDATA%\VOLM Voice\config.json`, que se crea en el primer arranque. Tiene los mismos campos que en el Mac, más estos:

| Campo | Para qué |
| --- | --- |
| `shape` | `island` (por defecto) o `notch`. |
| `voice` | Voz de Mónica: `monica` (por defecto, la suya), `sharvard-f`, `sharvard-m`, `davefx`, `miro`, `claude-mx`, `daniela-ar`. La nueva voz se descarga sola. |
| `persona` | `normal` (por defecto) o `paisa`, coqueta y de Medellín. En modo clase siempre es `normal`. |
| `voiceSpeed` | Velocidad de la voz (`1` normal, `1.1` algo más rápida). |
| `pushToTalkKey` | Tecla que mantienes para hablar: `rctrl` (por defecto), `ralt`, `f8`…`f13`, `scrolllock`, `pause`, `insert`. |
| `microphone` | Parte del nombre del micrófono si no quieres el predeterminado. |
| `openclawCommand` | Comando completo de OpenClaw si no lo encuentra solo, como `["C:\\herramientas\\openclaw.cmd"]` o `["wsl.exe", "-e", "openclaw"]`. |
| `openclawArgs` | Argumentos extra para `openclaw acp`, por ejemplo `["--url", "wss://…", "--token-file", "C:\\…"]` para usar el Gateway de otro equipo. |

### Enlaces

Igual que en el Mac: `volm-voice://listen`, `volm-voice://stop`, `volm-voice://ask?key=<urlKey>&q=<pregunta>` y `volm-voice://say?key=<urlKey>&text=<texto>`.

## Modelos y licencias

| Modelo | Licencia |
| --- | --- |
| Reconocimiento: Kroko, español (streaming zipformer) | CC-BY-SA |
| Voz `monica`: Supertonic 3, de Supertone | [BigScience OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE), con restricciones de uso |
| Voz `sharvard-f` / `sharvard-m` | CC BY 3.0 |
| Voz `davefx` | CC0 |
| Voz `miro` | CC BY-NC-SA 4.0 (solo uso no comercial) |
| Voz `claude-mx` | Apache-2.0 |
| Voz `daniela-ar` | CC BY-SA 4.0 |

La voz de Mónica es una mezcla de las voces de Supertonic 3. La receta está en `src/engine/monicaVoice.ts` y, para el Mac, en `Resources/monica-voice.swift`; son los mismos números, así que suena igual en todas partes. El archivo de la voz se crea en tu ordenador al descargar el modelo.

Los modelos se descargan de las publicaciones de [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), el motor que los ejecuta. No forman parte de este repositorio.

## Cómo funciona

- `src/core`: la lógica sin interfaz, portada de `Sources/VOLMVoiceCore`. Incluye la conversación, la palabra de activación, las intenciones, el filtro de eco, el troceo en frases, las tarjetas y el protocolo ACP.
- `src/main`: el proceso principal de Electron. Contiene el puente con OpenClaw, los ajustes, la bandeja, los enlaces, la tecla para hablar y la descarga de modelos. Los modelos se descomprimen en JavaScript, en un hilo aparte, porque el `tar.exe` de Windows 10 no trae bzip2.
- `src/engine`: el motor de voz, un proceso aparte con sherpa-onnx. Reconoce en streaming con el modelo Kroko y sintetiza con Supertonic 3 (la voz de Mónica) o con Piper. Antes de leer una frase, `src/core/spokenText.ts` escribe sus cifras con palabras.
- `src/renderer/audio`: una ventana oculta que captura el micrófono y reproduce la voz con el mismo audio de Chromium. Así el cancelador de eco sabe qué quitar.
- `src/renderer/island`, `stage`, `settings` y `src/ui`: la isla, el modo clase y los ajustes en HTML y CSS. La luz es un shader en GLSL (WebGL 2), `src/ui/light.ts`; las palabras se enfocan una a una en `src/ui/splitText.ts`.

## Tipografía

Como en el Mac, la interfaz está pensada para Suisse Int'l, que no se incluye. Sin ella se usa Segoe UI. Si tienes licencia, copia los archivos `.otf` en `windows/resources/fonts/`. Los instaladores nunca las incluyen.

Logs en `%APPDATA%\VOLM Voice\logs\volm-voice.log`. El log no guarda lo que se dice cerca del micrófono mientras Mónica espera su nombre: solo lo que le pides. Para depurar el reconocimiento de voz, arranca la app con `VOLM_LOG_TRANSCRIPTS=1` y el log guardará todo lo que transcribe.

## Desarrollo

Necesitas Node.js 22 o posterior. Todo funciona también en macOS y Linux. Los instaladores se generan desde cualquier sistema: `scripts/native.mjs` descarga antes el motor de voz de la plataforma de destino, y cada instalador lleva solo el suyo. En el Mac, la app usa su propio perfil (`VOLM Voice (Electron)`) y nunca toca el de la app nativa.

```bash
cd windows
npm install
npm run models      # descarga los modelos en windows/models (para tests y e2e)
npm test            # tests unitarios
npm run typecheck
npm run e2e         # la app entera con un micrófono y un OpenClaw falsos
npm start           # la app de verdad
npx electron . --cerebro        # la app, con la ventana Cerebro abierta
npx electron . --update         # la app, buscando ya una versión nueva
npm run pack        # la app empaquetada, sin instalador, para el sistema actual
npm run dist:win    # el instalador de Windows (dist/VOLM-Voice-<versión>-setup.exe)
npm run dist:linux  # los .deb de Linux, x64 y arm64
npm run start:fake  # la app con el OpenClaw falso (scripts/fake-openclaw.mjs)
npx electron . --demo --stage   # la interfaz sola, con texto de ejemplo
```

Para probar las actualizaciones sin publicar nada: `VOLM_VERSION` hace creer a la app que es otra versión, `VOLM_UPDATE_API` cambia GitHub por un servidor tuyo con la misma respuesta que `releases/latest`, y `VOLM_UPDATE_PLATFORM=linux` (o `win32`) descarga el instalador de ese sistema sin ejecutarlo.
