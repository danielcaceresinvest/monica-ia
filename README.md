# VOLM Voice — Mónica, tu asistente de voz

[![Versión](https://img.shields.io/github/v/release/danielcaceresinvest/monica-ia?label=versi%C3%B3n)](https://github.com/danielcaceresinvest/monica-ia/releases/latest)
[![Licencia](https://img.shields.io/github/license/danielcaceresinvest/monica-ia?label=licencia)](LICENSE)

Asistente de voz en español para **macOS, Windows y Linux**. Dices «Mónica», le hablas y te contesta con voz. El cerebro es un agente de [OpenClaw](https://github.com/openclaw/openclaw): Mónica puede leer tu correo, mirar tu agenda, buscar en la web o usar el ordenador, según las herramientas que tenga tu agente.

El reconocimiento de voz y la síntesis se hacen en tu ordenador. Lo que le pides sale hacia el modelo que tenga configurado OpenClaw.

<p align="center"><img src="windows/docs/isla.png" width="430" alt="La isla de Mónica con una tarjeta de confirmación para enviar un correo"></p>

## Descargas

Los instaladores de cada versión están en [**Releases**](https://github.com/danielcaceresinvest/monica-ia/releases/latest):

| Sistema | Archivo | Cómo se instala |
| --- | --- | --- |
| macOS 26 (Apple Silicon e Intel) | `VOLM-Voice-<versión>.dmg` | Arrastra VOLM Voice a Aplicaciones. |
| Windows 10 y 11 (64 bits) | `VOLM-Voice-<versión>-setup.exe` | Ábrelo; se instala para tu usuario. |
| Linux x64 / ARM64 (Ubuntu, Debian…) | `VOLM-Voice-<versión>-amd64.deb` / `-arm64.deb` | `sudo apt install ./VOLM-Voice-<versión>-amd64.deb` |

Mónica piensa con **OpenClaw**. Si no lo tienes, la propia Mónica lo instala. En su ventana **Cerebro de Mónica** (menú › Cerebro de Mónica…) eliges el modelo iniciando sesión en el navegador, sin pegar claves: **Entrar con OpenRouter** (gratis), **Entrar con ChatGPT** o **Entrar con Claude** (con tu plan; si falta Claude Code, Mónica lo instala). No hace falta suscripción de Claude. Las claves API, Ollama y otros proveedores siguen en «Avanzado». Detalles en [`windows/README.md`](windows/README.md#cerebro-openclaw-y-el-modelo).

Los instaladores no están firmados. La primera vez, Windows SmartScreen avisa: pulsa «Más información» y «Ejecutar de todas formas». macOS bloquea la app: ve a Ajustes del Sistema › Privacidad y seguridad y pulsa «Abrir igualmente».

Qué cambia en cada versión: [CHANGELOG.md](CHANGELOG.md).

| | Mac | Windows y Linux |
| --- | --- | --- |
| App | Nativa, en Swift (esta carpeta) | Electron + TypeScript ([`windows/`](windows/README.md)) |
| Reconocimiento de voz | El de macOS | Kroko (sherpa-onnx), sin conexión |
| Voz | Siri | Piper (sherpa-onnx), sin conexión |
| Hablar sin decir «Mónica» | Menú › Hablar con Mónica, o mantener ⌥ derecha | Bandeja › Hablar con Mónica; en Windows, también manteniendo Ctrl derecha |

El resto de este documento es para el Mac. Windows y Linux tienen su propia guía en [`windows/README.md`](windows/README.md).

## Mac

### Requisitos

- **macOS 26** o posterior, en Apple Silicon o Intel.
- **OpenClaw**. Si no lo tienes, Mónica lo instala en `~/.openclaw` desde la ventana Cerebro de Mónica, que se abre sola si no lo encuentra. Si ya lo tienes, lo busca en `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` y `~/.openclaw/bin`.
- Una **voz de Siri en español** descargada: Ajustes del Sistema › Accesibilidad › Contenido leído › Voz del sistema › Gestionar voces. Por defecto se usa `com.apple.siri.natural.Luisa`.
- Para compilar: **Xcode** o las Command Line Tools con Swift 6 (`xcode-select --install`).

### Instalación desde el código

```bash
git clone https://github.com/danielcaceresinvest/monica-ia.git
cd monica-ia
./make-cert.sh   # una sola vez: certificado local para que macOS recuerde los permisos
./build.sh       # compila e instala en ~/Applications/VOLM Voice.app
open ~/Applications/"VOLM Voice.app"
```

La primera vez macOS pide permiso para el micrófono y el reconocimiento de voz. Mónica aparece en la barra de menús.

`make-cert.sh` crea un certificado autofirmado «VOLM Dev» en tu llavero. Es opcional: sin él la app se firma ad hoc y macOS vuelve a pedir los permisos tras cada compilación.

`./build.sh --dmg` genera `build/VOLM-Voice-<versión>.dmg`, para Apple Silicon e Intel, sin instalar nada en tu Mac y sin las fuentes de pago. Es el `.dmg` que se publica en cada versión.

### Uso

- «Mónica, ¿qué tiempo hace en Sevilla?» — la palabra de activación y la pregunta pueden ir juntas.
- Tras la respuesta hay unos segundos para seguir hablando sin repetir su nombre.
- «Mónica, cállate» la interrumpe. «Gracias, Mónica» cierra la conversación.
- Desde el menú: hablar ahora, pausar la escucha, reconectar con OpenClaw, elegir el cerebro (el modelo), modo clase (ventana grande para proyector) y buscar actualizaciones.

Opciones de arranque: `--demo` recorre todos los estados sin micrófono ni OpenClaw, `--stage` abre el modo clase, `--cerebro` la ventana del modelo y `--update` la de actualizaciones.

### Actualizaciones

La app del `.dmg` busca en GitHub una versión nueva al rato de arrancar y después una vez al día. Si la hay, abre la ventana **Actualizar Mónica** con las novedades. También puedes buscar a mano: menú › Buscar actualizaciones…

**Descargar e instalar** hace esto:

1. Descarga el `.dmg` de la versión.
2. Comprueba su SHA256 contra el `SHA256SUMS.txt` de la versión. Si no coincide, lo borra y no instala nada.
3. Copia la app nueva junto a la tuya y verifica su firma.
4. Cierra Mónica, cambia una app por otra y la vuelve a abrir.

Si la carpeta de la app no se puede escribir, abre el `.dmg` para que la arrastres tú. Una app compilada con `./build.sh` no se sustituye nunca: también abre el `.dmg`, para no pisar tu propia compilación.

Se desactiva en Ajustes › Actualizaciones. Para probarlo sin publicar nada: `VOLM_VERSION`, `VOLM_UPDATE_API` (un servidor con la misma respuesta que `releases/latest`) y `VOLM_UPDATE_DRY_RUN=1`, que descarga y comprueba sin instalar.

### Configuración

`~/Library/Application Support/VOLM Voice/config.json` se crea al primer arranque. Campos útiles:

| Campo | Para qué |
| --- | --- |
| `wakeWords` | Palabras de activación, sin tildes (`["oye monica", "monica"]`). Cámbialas para que tu asistente se llame de otra forma. |
| `voiceId` | Identificador de la voz del sistema. |
| `locale` | Idioma del reconocimiento (`es_ES`). |
| `sessionKey` | Sesión de OpenClaw a la que habla (`agent:main:voz`). |
| `followUpSeconds` | Segundos para seguir hablando tras una respuesta. |
| `briefingEnabled`, `briefingHour`, `briefingMinute`, `briefingPrompt` | Resumen de la mañana automático. |
| `urlKey` | Secreto para los enlaces `volm-voice://ask` y `volm-voice://say`. Se genera solo; no lo compartas. |

Reinicia la app tras editar el archivo.

#### Enlaces

- `volm-voice://listen`, `volm-voice://stop`, `volm-voice://stage`
- `volm-voice://ask?key=<urlKey>&q=<pregunta>` — le pregunta algo.
- `volm-voice://say?key=<urlKey>&text=<texto>` — dice un aviso en voz alta (útil para tareas en segundo plano).

### Tipografía

La interfaz está diseñada con Suisse Int'l, una fuente de pago que **no** se incluye en el repositorio ni en los instaladores. Sin ella se usa la fuente del sistema. Si tienes licencia, copia los `.otf` en `Resources/Fonts/` antes de ejecutar `./build.sh`.

### Desarrollo

```bash
swift build
swift test
```

`VOLMVoiceCore` contiene la lógica sin dependencias de interfaz (conversación, palabra de activación, protocolo ACP, troceo en frases) y está cubierta por tests. `VOLMVoice` es la app: audio, reconocimiento, voz, isla y orbe.

Logs en `~/Library/Logs/VOLM Voice/volm-voice.log`.

## Versiones

Mónica sigue [versionado semántico](https://semver.org/lang/es/) y todas las plataformas comparten el mismo número. Cada versión tiene su etiqueta `vX.Y.Z`, su entrada en [CHANGELOG.md](CHANGELOG.md) y sus instaladores en [Releases](https://github.com/danielcaceresinvest/monica-ia/releases). Cómo se publica una versión: [CONTRIBUTING.md](CONTRIBUTING.md#versiones).

## Contribuir

El proyecto es de la comunidad. Lee [CONTRIBUTING.md](CONTRIBUTING.md) y abre un issue o un pull request.

## Licencia

[GPL-3.0](LICENSE). Puedes usar, estudiar, modificar y compartir el código. Si distribuyes una versión modificada, debe publicarse también bajo GPL-3.0, con su código fuente.

Los modelos de voz de Windows y Linux se descargan en el primer arranque y tienen su propia licencia: están en [`windows/README.md`](windows/README.md#modelos-y-licencias).
