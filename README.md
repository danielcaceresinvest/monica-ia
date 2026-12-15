<h1 align="center">Mónica</h1>

<p align="center">
  <b>Tu asistente de voz en español para macOS, Windows y Linux.</b><br>
  Dices «Mónica», le hablas y te contesta con su propia voz. Gratis.
</p>

<p align="center">
  <a href="https://github.com/danielcaceresinvest/monica-ia/releases/latest"><img src="https://img.shields.io/github/v/release/danielcaceresinvest/monica-ia?label=versi%C3%B3n&color=4a86f5" alt="Versión"></a>
  <a href="https://github.com/danielcaceresinvest/monica-ia/releases"><img src="https://img.shields.io/github/downloads/danielcaceresinvest/monica-ia/total?label=descargas&color=4a86f5" alt="Descargas"></a>
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-0b1a3a" alt="macOS, Windows y Linux">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/danielcaceresinvest/monica-ia?label=licencia&color=0b1a3a" alt="Licencia"></a>
</p>

<p align="center">
  <img src="docs/monica.gif" width="640" alt="Mónica escucha «¿qué tiempo hace en Sevilla?», consulta la web y contesta en subtítulos; después prepara un correo y pregunta «¿Lo envío?» con los botones No y Sí, hazlo">
</p>

<p align="center">
  <a href="https://github.com/danielcaceresinvest/monica-ia/releases/latest"><b>Descargar</b></a> ·
  <a href="#qué-hace">Qué hace</a> ·
  <a href="#empieza-en-un-minuto">Empieza en un minuto</a> ·
  <a href="#hazla-tuya">Hazla tuya</a> ·
  <a href="windows/README.md">Windows y Linux</a> ·
  <a href="CHANGELOG.md">Novedades</a>
</p>

## Qué hace

- **Escucha su nombre.** «Mónica, ¿qué tiempo hace en Sevilla?»: el nombre y la pregunta pueden ir juntos. Tras la respuesta tienes unos segundos para seguir hablando sin repetirlo.
- **Hace cosas por ti.** El cerebro es un agente de [OpenClaw](https://github.com/openclaw/openclaw): según las herramientas que tenga, lee tu correo, mira tu agenda, busca en la web o usa el ordenador. Antes de algo delicado, como enviar un correo, te pregunta «¿Lo hago?».
- **No borra nada sin preguntarte.** Te enseña qué se perdería y espera tu «sí». Lo que apruebas va a la papelera, y las carpetas esenciales no las toca ni con permiso. [Cómo funciona](#no-borra-nada-sin-preguntarte).
- **Tiene voz propia.** Natural, creada para ella y la misma en Mac, Windows y Linux. Lee bien las horas, las fechas, los euros y los teléfonos, y cada palabra aparece en pantalla cuando la dice.
- **Gratis y sin pegar claves.** Entras con una cuenta gratuita de OpenRouter en el navegador y Mónica usa sus modelos gratis, con un límite de 50 peticiones al día.
- **Tu voz se queda en tu ordenador.** Mónica te entiende y te habla sin conexión. Solo sale lo que le pides, hacia el modelo que hayas elegido.
- **Modo clase.** Una ventana grande que se ilumina con la voz, con los subtítulos en grande, para proyectar en clase o en una reunión.
- **Resumen de la mañana.** A la hora que elijas te cuenta tu agenda, el correo importante y el tiempo.
- **Se actualiza sola.** Avisa cuando hay una versión nueva en GitHub, la descarga, comprueba que no se ha alterado y la instala.

<table>
  <tr>
    <td width="50%" valign="top"><img src="windows/docs/cerebro.png" alt="Ventana Cerebro de Mónica con el botón Entrar con OpenRouter"></td>
    <td width="50%" valign="top"><img src="windows/docs/modo-clase.png" alt="Modo clase: la ventana iluminada desde abajo y la respuesta de Mónica en subtítulos"></td>
  </tr>
  <tr>
    <td align="center"><b>Cerebro de Mónica</b>: inicia sesión y listo.</td>
    <td align="center"><b>Modo clase</b>: para la pantalla grande.</td>
  </tr>
</table>

## Empieza en un minuto

1. **Descarga** el instalador de tu sistema desde [Releases](https://github.com/danielcaceresinvest/monica-ia/releases/latest) (abajo tienes cuál elegir) y ábrelo.
2. **Elige su cerebro** en menú › Cerebro de Mónica… Si no tienes OpenClaw, esa ventana se abre sola y Mónica lo instala. Pulsa **Entrar con OpenRouter**: es gratis.
3. **Habla.** Di «Mónica» y pregunta lo que quieras. La primera vez descarga su voz; en el Mac, mientras tanto, habla con la de Siri.

## Hazla tuya

Todo esto se cambia desde su menú, sin tocar archivos:

| | Qué eliges | Dónde |
| --- | --- | --- |
| **Forma** | Isla dinámica, que flota bajo el borde de la pantalla, o notch dinámico, que cuelga de él | Ajustes › Forma («Forma y luz» en el Mac) |
| **Voz** | La de Mónica, la de Siri en el Mac u otras seis en Windows y Linux | Ajustes › Voz |
| **Personalidad** | La de siempre o **Paisa coqueta**: te habla de vos, con picardía, y te dice «papi». En modo clase vuelve a ser la de siempre | Ajustes › Voz |
| **Modelo** | Cualquiera de los modelos gratis de OpenRouter, o «Automático» | Menú › Modelo |
| **Luz** | Más calma o más oleaje, y cuánto reacciona a la voz | Ajustes › Luz («Forma y luz» en el Mac) |

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/forma-isla.png" alt="Isla dinámica: una cápsula negra que flota bajo el borde de la pantalla, iluminada desde abajo, con la respuesta de Mónica"></td>
    <td width="50%" valign="top"><img src="docs/forma-notch.png" alt="Notch dinámico: la misma respuesta en una forma negra que cuelga del borde de la pantalla"></td>
  </tr>
  <tr>
    <td align="center"><b>Isla dinámica</b>: de serie en Windows y Linux.</td>
    <td align="center"><b>Notch dinámico</b>: de serie en los MacBook con notch.</td>
  </tr>
</table>

En el MacBook Pro con pantalla OLED, Mónica sale siempre de su Dynamic Island, así que no hay forma que elegir.

## No borra nada sin preguntarte

La norma no depende de que el modelo se porte bien. Es un complemento de OpenClaw, **Protección de Mónica**, que mira cada orden antes de que se ejecute:

1. Si la orden elimina algo, la frena y Mónica te enseña una tarjeta con lo que se perdería.
2. Solo cuenta tu respuesta, por voz o con el botón. Un «sí, pero…» no es un sí, y el modelo no puede contestar por ti.
3. Con tu «sí», los archivos van a la papelera. El permiso vale para esos archivos, una vez.

- **También pregunta** antes de sobrescribir un archivo, perder cambios de Git, desinstalar un programa, programar una tarea que borre, o eliminar correos, eventos y recordatorios. Eso no pasa por la papelera, y la tarjeta lo avisa.
- **Nunca borra**, aunque digas que sí: tu carpeta personal, Documentos, Escritorio, Descargas y similares enteras, el sistema, los discos, las copias de seguridad, tus claves (`.ssh`…) ni la propia protección.
- **Dónde actúa:** en la conversación de Mónica y en las tareas que ella encarga a otras. Tus otros chats de OpenClaw siguen como estaban.
- **Se instala sola** la primera vez y reinicia el Gateway de OpenClaw. Si la desactivas con `openclaw plugins disable monica-guard`, Mónica lo respeta y lo avisa en su menú. Con un OpenClaw en otro equipo, instálala allí: `openclaw plugins install <carpeta guard de este repositorio> --force --accept-capabilities`.

Protege de errores y de malos consejos. No es una jaula contra un programa hecho a propósito para esquivarla, así que conserva tus copias de seguridad.

## Descargas

Los instaladores de cada versión están en [**Releases**](https://github.com/danielcaceresinvest/monica-ia/releases/latest):

| Sistema | Archivo | Cómo se instala |
| --- | --- | --- |
| macOS 26 (Apple Silicon e Intel) | `VOLM-Voice-<versión>.dmg` | Arrastra VOLM Voice a Aplicaciones. |
| Windows 10 y 11 (64 bits) | `VOLM-Voice-<versión>-setup.exe` | Ábrelo; se instala para tu usuario. |
| Linux x64 / ARM64 (Ubuntu, Debian…) | `VOLM-Voice-<versión>-amd64.deb` / `-arm64.deb` | `sudo apt install ./VOLM-Voice-<versión>-amd64.deb` |

Mónica piensa con **OpenClaw**. Si no lo tienes, la propia Mónica lo instala. En su ventana **Cerebro de Mónica** (menú › Cerebro de Mónica…) pulsas **Entrar con OpenRouter** y entras en el navegador con una cuenta gratuita, sin pegar claves. El plan gratis de OpenRouter da 50 peticiones al día; una pregunta gasta una o varias. En «Avanzado» hay otras opciones gratis: Ollama, en tu propio ordenador, y Groq y Gemini, con una clave gratuita. Detalles en [`windows/README.md`](windows/README.md#cerebro-openclaw-y-el-modelo).

Los instaladores no están firmados. La primera vez, Windows SmartScreen avisa: pulsa «Más información» y «Ejecutar de todas formas». macOS bloquea la app: ve a Ajustes del Sistema › Privacidad y seguridad y pulsa «Abrir igualmente».

Qué cambia en cada versión: [CHANGELOG.md](CHANGELOG.md).

| | Mac | Windows y Linux |
| --- | --- | --- |
| App | Nativa, en Swift (esta carpeta) | Electron + TypeScript ([`windows/`](windows/README.md)) |
| Reconocimiento de voz | El de macOS | Kroko (sherpa-onnx), sin conexión |
| Voz | La de Mónica (Supertonic 3), sin conexión, o la de Siri | La de Mónica (Supertonic 3), sin conexión, o Piper |
| Hablar sin decir «Mónica» | Menú › Hablar con Mónica, o mantener ⌥ derecha | Bandeja › Hablar con Mónica; en Windows, también manteniendo Ctrl derecha |

El resto de este documento es para el Mac. Windows y Linux tienen su propia guía en [`windows/README.md`](windows/README.md).

## Mac

### Requisitos

- **macOS 26** o posterior, en Apple Silicon o Intel.
- **OpenClaw**. Si no lo tienes, Mónica lo instala en `~/.openclaw` desde la ventana Cerebro de Mónica, que se abre sola si no lo encuentra. Si ya lo tienes, lo busca en `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` y `~/.openclaw/bin`.
- Las **Command Line Tools** con Swift 6 (`xcode-select --install`), o Xcode. La voz de Mónica funciona con ellas.
- Unos 350 MB libres para la voz de Mónica. Se descarga en el primer arranque en `~/Library/Application Support/VOLM Voice/models`.
- Opcional: una **voz de Siri en español**, que habla mientras se descarga la de Mónica, o siempre si la eliges en Ajustes › Voz. Está en Ajustes del Sistema › Accesibilidad › Contenido leído › Voz del sistema › Gestionar voces. Por defecto se usa `com.apple.siri.natural.Luisa`.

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
- Si va a eliminar algo o pide confirmación («¿Lo envío?»), aparece una tarjeta con «No» y «Sí, hazlo». También puedes contestar en voz alta.
- Un clic en la isla la pone a escuchar, envía lo que llevas dicho o la para. La luz es plateada cuando hablas tú y azul cuando habla ella.
- Desde el menú: hablar ahora, pausar la escucha, elegir el modelo gratis con el que piensa (menú › Modelo), reconectar con OpenClaw, abrir Cerebro de Mónica, modo clase (ventana grande para proyector) y buscar actualizaciones.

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
| `ownVoice` | `true`, la voz de Mónica; `false`, la de Siri. |
| `voiceId` | Identificador de la voz de Siri. |
| `persona` | `normal` o `paisa`, coqueta y de Medellín. En modo clase siempre es `normal`. |
| `shape` | `island` o `notch`. Si no está, la que le va a la pantalla. En el MacBook Pro OLED no se usa. |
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

`VOLMVoiceCore` contiene la lógica sin dependencias de interfaz (conversación, palabra de activación, protocolo ACP, troceo en frases, lectura de cifras, personalidad y forma según la pantalla) y está cubierta por tests. `VOLMVoice` es la app: audio, reconocimiento, voz, isla y luz. `Resources/monica-voice.swift` es un proceso aparte que descarga la voz de Mónica y la genera con [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). `guard` es el complemento de OpenClaw que pide permiso antes de eliminar, el mismo para los tres sistemas; sus tests están en `windows/test/main/guard.test.ts`.

Logs en `~/Library/Logs/VOLM Voice/volm-voice.log`. El log no guarda lo que se dice cerca del micrófono mientras Mónica espera su nombre: solo lo que le pides. Para depurar el reconocimiento de voz, arranca la app con `VOLM_LOG_TRANSCRIPTS=1` y el log guardará todo lo que transcribe.

## Versiones

Mónica sigue [versionado semántico](https://semver.org/lang/es/) y todas las plataformas comparten el mismo número. Cada versión tiene su etiqueta `vX.Y.Z`, su entrada en [CHANGELOG.md](CHANGELOG.md) y sus instaladores en [Releases](https://github.com/danielcaceresinvest/monica-ia/releases). Cómo se publica una versión: [CONTRIBUTING.md](CONTRIBUTING.md#versiones).

## Contribuir

El proyecto es de la comunidad. Lee [CONTRIBUTING.md](CONTRIBUTING.md) y abre un issue o un pull request. La rama `main` está protegida: solo el autor fusiona en ella.

## Licencia

[GPL-3.0](LICENSE). Puedes usar, estudiar, modificar y compartir el código. Si distribuyes una versión modificada, debe publicarse también bajo GPL-3.0, con su código fuente.

Los modelos de voz se descargan en el primer arranque y tienen su propia licencia: están en [`windows/README.md`](windows/README.md#modelos-y-licencias).
