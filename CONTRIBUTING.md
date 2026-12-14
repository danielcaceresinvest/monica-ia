# Contribuir

Gracias por querer mejorar Mónica. Cualquier aportación es bienvenida: código, pruebas, documentación, traducciones o ideas.

## Ramas

- `main`: versión estable. Protegida: nadie hace push directo, solo entra código por pull request aprobado y con los tests en verde en local.
- `develop`: integración. Aquí llegan todos los pull requests. Protegida igual que `main`.
- Ramas de trabajo, siempre desde `develop`:
  - `feature/<nombre>` para funciones nuevas (`feature/wake-word-ingles`).
  - `fix/<nombre>` para fallos (`fix/eco-voz`).
  - `docs/<nombre>` para documentación.

Cuando `develop` está estable, se abre un pull request de `develop` a `main` para publicar versión.

## Cómo empezar

1. Abre un issue antes de un cambio grande, para hablarlo primero.
2. Haz un fork y crea tu rama desde `develop`:
   ```bash
   git checkout develop
   git pull
   git checkout -b feature/mi-mejora
   ```
3. Comprueba que todo compila y que los tests pasan:
   ```bash
   swift build
   swift test
   ```
4. Abre un pull request **contra `develop`** explicando qué cambia y por qué. No hay CI en GitHub: indica en el pull request que `swift build` y `swift test` pasan en tu máquina.

### Versión de Windows

La app de Windows está en `windows/` (Electron + TypeScript). Comprueba antes de abrir el pull request:

```bash
cd windows
npm install
npm run models    # una vez: modelos para los tests
npm test
npm run typecheck
npm run e2e
```

La lógica sin interfaz va en `windows/src/core` y debe seguir a la de `Sources/VOLMVoiceCore`: si cambias una, cambia la otra y sus tests.

## Pautas

- La lógica sin interfaz va en `VOLMVoiceCore` y lleva tests.
- Sigue el estilo del código que ya existe.
- No subas fuentes de pago, claves ni datos personales.
- Para un fallo, adjunta las líneas relevantes de `~/Library/Logs/VOLM Voice/volm-voice.log`.

## Licencia

VOLM Voice se publica bajo GPL-3.0. Al contribuir, aceptas que tu código se distribuya con esa licencia. Cualquier versión modificada que se distribuya debe seguir siendo abierta.
