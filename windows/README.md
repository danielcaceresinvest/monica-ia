# VOLM Voice para Windows

Mónica en Windows. Es una app de Electron escrita en TypeScript que reproduce la versión de macOS:

- `src/core`: la lógica sin interfaz, portada de `Sources/VOLMVoiceCore`. Incluye la máquina de estados de la conversación, la palabra de activación, las intenciones («para», «gracias»), el filtro de eco, el troceo en frases, las tarjetas `[[tarjeta: …]]` y el protocolo ACP de OpenClaw. No depende de Electron.
- `test/core`: los tests de la versión de macOS, portados a Vitest, más algunos nuevos.

## Desarrollo

Necesitas Node.js 22 o posterior.

```bash
cd windows
npm install
npm test
npm run typecheck
```
