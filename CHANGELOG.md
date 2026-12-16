# Changelog

Los cambios de cada versión de Mónica. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones siguen [versionado semántico](https://semver.org/lang/es/). Mac, Windows y Linux comparten número de versión.

## [Sin publicar]

## [0.3.0] - 2026-12-15

Mónica estrena voz, isla y logo, piensa solo con modelos gratis y no borra nada sin preguntarte. Si tienes la 0.2.0, se actualiza sola.

### Añadido

- **Nada se elimina sin tu permiso.** Antes de borrar un archivo, un correo, un evento o cualquier otra cosa, Mónica se para, te enseña qué se perdería y espera tu respuesta. Si dices que sí, los archivos van a la papelera, no se borran del todo. Antes esto era solo una instrucción para el modelo, que podía saltársela; ahora lo impone un complemento de OpenClaw, «Protección de Mónica», que frena la orden antes de que se ejecute. Las carpetas esenciales (tu carpeta personal, Documentos, el sistema, tus claves…) no las borra ni con permiso. Mónica lo instala sola, reinicia el Gateway de OpenClaw una vez y comprueba en cada arranque que está en marcha de verdad.
- **Elegir el modelo desde el menú de Mónica**: «Modelo», en la barra de menús del Mac y en la bandeja de Windows y Linux, con los modelos gratis de OpenRouter. Arriba salen los recomendados y «Automático»; el resto, en «Más modelos gratis». Antes de cambiar, Mónica comprueba que el modelo contesta, y luego dice en voz alta con cuál piensa. Si no contesta, sigue con el que tenías. La lista sale de OpenRouter, así que los modelos nuevos aparecen solos; si algún día hay un DeepSeek gratis, irá el primero.
- **Mónica tiene voz propia**, natural y la misma en Mac, Windows y Linux. Es una mezcla de voces de Supertonic 3 hecha para ella: no imita a nadie. Funciona en tu ordenador, sin conexión y gratis. La primera vez se descarga (129 MB; en el Mac, 19 MB más para el motor). Mientras tanto habla con la voz que ya tuvieras: en el Mac, la de Siri. En Ajustes › Voz puedes volver a la de antes.
- Lee bien las cifras: horas, fechas, euros, porcentajes, teléfonos, medidas, siglas y direcciones de correo.
- **Isla dinámica o notch dinámico.** En Windows y Linux, Mónica aparece ahora en una isla que flota bajo el borde de la pantalla; en Ajustes › Forma puedes volver al notch. En un MacBook con notch eliges entre los dos. En el MacBook Pro con pantalla OLED sale siempre de su Dynamic Island, sin nada que elegir.
- **Las palabras se enfocan una a una.** Lo que dices aparece según lo oye Mónica, y su respuesta, al ritmo al que la dice. Cada palabra entra desenfocada y sube hasta su sitio; cuando se van, se desenfocan igual. Si la respuesta no cabe, sube despacio siguiendo la voz, en lugar de cortarse de golpe.
- **Logo nuevo**: la ó de Mónica, con una gota por tilde, en la app, en la bandeja y en la barra de menús.

### Cambiado

- **La app se llama Mónica.** Antes era «VOLM Voice». El nombre cambia solo al actualizar, y tus ajustes, permisos y modelos siguen donde estaban. Si en el Mac la instalas a mano, Mónica te pregunta si tira la antigua a la papelera.
- **Luz en lugar de burbuja.** La isla y el modo clase se iluminan desde abajo: en plata cuando hablas tú, en azul hielo cuando habla ella, con un destello que va y viene mientras piensa. Mientras espera tu respuesta, la luz del borde se recoge hacia el centro. Con la isla cerrada ya no se dibuja nada.
- El texto de la isla es más grande y los botones de las tarjetas ya no van en mayúsculas. En Ajustes, «Esfera» pasa a llamarse «Luz», con «Calma» y «Oleaje»; tus valores se conservan.
- Los ajustes, la ventana Cerebro y el actualizador de Windows y Linux dejan el rojo y usan el mismo azul.
- **Todos los cerebros son gratis.** La ventana Cerebro de Mónica tiene un solo botón principal, **Entrar con OpenRouter**. En «Avanzado» quedan Ollama, Groq y Gemini.
- Al entrar con OpenRouter, Mónica hace una sola pregunta de prueba al modelo que prefiere y pasa al siguiente si no contesta. Antes probaba todos los modelos gratis, y eso gastaba una buena parte de las 50 peticiones gratis del día antes de la primera pregunta. También deja dos modelos gratis de reserva.
- Con Ollama, Mónica quita los modelos de reserva de internet, para que nada salga de tu ordenador.

### Quitado

- **Entrar con ChatGPT** y **Entrar con Claude**, las claves API de pago y «Otro proveedor». Si ya usas uno de esos modelos, OpenClaw lo conserva y Mónica lo sigue usando hasta que elijas otro.

### Arreglado

- Mónica ya no se queda callada cuando el modelo falla, por ejemplo porque se ha acabado el cupo gratis del día: te dice que no le ha llegado respuesta.
- Elegir un cerebro no servía de nada si el agente de Mónica tenía un modelo propio en OpenClaw (`agents.entries.main.model`): la ventana enseñaba el elegido y contestaba el otro. Ahora enseña el que contesta de verdad y, al elegir uno, quita el que estaba fijado.
- Al entrar con OpenRouter, Mónica descartaba sin motivo los modelos gratis que siempre razonan antes de contestar, como Muse Ember.
- Si un modelo gratis está saturado, Mónica ya no dice que se ha acabado el cupo del día.
- Si el acceso guardado de OpenRouter deja de valer, Mónica vuelve a abrir el inicio de sesión.
- Mónica vuelve a contestar después de 30 días sin usarla. OpenClaw archiva las conversaciones que llevan ese tiempo paradas y rechaza todo lo que se les envía; Mónica decía «No he podido completarlo» a cada pregunta, con cualquier modelo. Ahora recupera la conversación, con su historial, y repite la pregunta sola.
- El log dice por qué OpenClaw rechaza una pregunta. Antes solo ponía `Internal error`.
- Cerebro de Mónica: si OpenClaw no puede instalar su servicio, el Gateway, Mónica explica por qué en lugar de mostrar las últimas líneas de OpenClaw. En Linux, cuando la carpeta `~/.config/systemd/user` admite escritura de otros usuarios, dice qué carpeta es y cómo quitarles el permiso ([#21](https://github.com/danielcaceresinvest/monica-ia/issues/21)).
- Si una primera configuración se quedó a medias, sin el servicio, Mónica lo instala con `openclaw gateway install` en el siguiente intento. Antes se lo saltaba, decía «Listo» y no contestaba.
- Mónica ya no dice «Listo» si el Gateway de OpenClaw no responde.

### Seguridad

- El log ya no guarda lo que se dice cerca del micrófono mientras Mónica espera su nombre. Antes quedaba escrito todo lo que transcribía; ahora solo lo que le pides. Para depurar el reconocimiento, `VOLM_LOG_TRANSCRIPTS=1`. Los logs que ya tienes conservan lo anterior: bórralos si quieres.

## [0.2.0] - 2026-12-14

Primera versión que se actualiza sola. Si tienes la 0.1.0, instala esta a mano una vez; las siguientes llegarán solas.

### Añadido

- Mac: **actualizaciones desde GitHub**. La app del `.dmg` busca una versión nueva al arrancar y una vez al día, descarga el `.dmg`, comprueba su SHA256 y su firma, y se sustituye y se vuelve a abrir sola. Una compilación local abre el `.dmg` en lugar de sustituirse.
- Windows y Linux: **actualizaciones desde GitHub**. Mónica busca una versión nueva al arrancar y una vez al día, la descarga, comprueba su SHA256 y la instala (en Windows, con el instalador en silencio; en Linux, con `pkexec apt-get install`). Se puede desactivar en Ajustes.
- Windows, Linux y Mac: en la ventana **Cerebro de Mónica** ya no hace falta pegar claves. La pantalla principal tiene **Entrar con OpenRouter** (gratis), **Entrar con ChatGPT** y **Entrar con Claude**, que inician sesión en el navegador; Mónica instala Claude Code si falta. Las claves API, Ollama y otros proveedores pasan a **Avanzado**. Se puede cancelar un inicio de sesión que espera al navegador.
- Mac: la misma ventana **Cerebro de Mónica**, nativa, en el menú y en Ajustes, con la lógica en `VOLMVoiceCore` y sus tests.
- Windows y Linux: ventana **Cerebro de Mónica** para elegir el modelo, gratis (Ollama, OpenRouter, Groq, Gemini) o de pago (Claude y ChatGPT con suscripción, claves API, otros proveedores). Instala OpenClaw con su instalador oficial si falta, hace su configuración inicial y se abre sola cuando Mónica no encuentra OpenClaw.
- Versiones con número único para las tres plataformas, este CHANGELOG y los scripts `scripts/version.mjs` y `scripts/release.sh` para publicar cada versión con sus instaladores.

### Cambiado

- El README principal cubre Mac, Windows y Linux, con descargas y versiones, y abre con una portada y un GIF de Mónica.
- Nueva burbuja de Mónica en las tres plataformas: una gota de luz azul (tono Océano) con brillo de cristal, que cambia de forma con la voz. Sustituye al líquido rojo. Azul cuando habla Mónica, plata cuando hablas tú o piensa, gris sin conexión. El punto de estado y el botón «Sí, hazlo» de la isla y del modo clase pasan del rojo a ese azul.

## [0.1.0] - 2026-12-14

Primera versión con instaladores.

### Añadido

- Versión para Windows y Linux en `windows/` (Electron + TypeScript): la misma conversación que en el Mac, la isla con el orbe, el modo clase, los ajustes, el resumen de la mañana y los enlaces `volm-voice://`.
- Reconocimiento de voz (Kroko) y voz de Mónica (Piper) sin conexión, con sherpa-onnx. Los modelos se descargan en el primer arranque.
- OpenClaw instalado en Windows o dentro de WSL.
- En Windows, mantener una tecla para hablar (por defecto Ctrl derecha).
- Instaladores: `.exe` para Windows, `.deb` x64 y ARM64 para Linux y `.dmg` universal con la app nativa del Mac. El `.dmg` de esta versión lleva la app del Mac con el número 0.2.0, de antes de unificar las versiones.

### Quitado

- La CI de GitHub. Las comprobaciones se hacen en local antes de cada pull request.

[Sin publicar]: https://github.com/danielcaceresinvest/monica-ia/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/danielcaceresinvest/monica-ia/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/danielcaceresinvest/monica-ia/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/danielcaceresinvest/monica-ia/releases/tag/v0.1.0
