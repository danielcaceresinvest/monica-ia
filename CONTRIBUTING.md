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

### Versión de Windows y Linux

La app de Windows y Linux está en `windows/` (Electron + TypeScript). Comprueba antes de abrir el pull request:

```bash
cd windows
npm install
npm run models    # una vez: modelos para los tests
npm test
npm run typecheck
npm run e2e
```

La lógica sin interfaz va en `windows/src/core` y debe seguir a la de `Sources/VOLMVoiceCore`: si cambias una, cambia la otra y sus tests.

## Versiones

Mónica sigue [versionado semántico](https://semver.org/lang/es/), con un solo número para Mac, Windows y Linux. Mientras sea 0.x, sube el segundo número (0.**2**.0) con funciones nuevas o cambios que rompen algo, y el tercero (0.2.**1**) con arreglos.

Si tu pull request cambia algo que nota quien usa Mónica, añade una línea a [CHANGELOG.md](CHANGELOG.md), en «Sin publicar».

Para publicar una versión hace falta un Mac, Node.js y `gh` con sesión iniciada:

1. Crea una rama `release/X.Y.Z` y ejecuta `node scripts/version.mjs X.Y.Z`. Pone el número en `Resources/Info.plist` y en `windows/package.json`, y convierte «Sin publicar» del CHANGELOG en la entrada de la versión, con fecha. Revisa esa entrada y lleva la rama a `main` por pull request, como cualquier cambio.
2. Con `main` actualizado, ejecuta `scripts/release.sh --dry-run`. Pasa los tests del Mac y de `windows/`, el e2e, y genera los cuatro instaladores y las notas en `build/release/vX.Y.Z/`, sin publicar nada.
3. Si todo está bien, `scripts/release.sh`. Crea la etiqueta `vX.Y.Z` y la Release en GitHub con los instaladores, sus sumas SHA-256 y la entrada del CHANGELOG. Queda como la última versión en el lateral del repositorio. Con `--pre` se publica como versión previa.

## Pautas

- La lógica sin interfaz va en `VOLMVoiceCore` y lleva tests.
- Sigue el estilo del código que ya existe.
- No subas fuentes de pago, claves ni datos personales.
- Para un fallo, adjunta las líneas relevantes de `~/Library/Logs/VOLM Voice/volm-voice.log`.

## Licencia

VOLM Voice se publica bajo GPL-3.0. Al contribuir, aceptas que tu código se distribuya con esa licencia. Cualquier versión modificada que se distribuya debe seguir siendo abierta.
