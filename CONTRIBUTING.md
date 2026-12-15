# Contribuir

Gracias por querer mejorar Mónica. Cualquier aportación es bienvenida: código, pruebas, documentación, traducciones o ideas.

## Ramas

`main` es la única rama permanente. Está protegida: nadie hace push directo, todo entra por pull request y solo el autor del proyecto, [@danielcaceresinvest](https://github.com/danielcaceresinvest), los fusiona.

Las ramas de trabajo salen siempre de `main` y se borran al fusionarse:

| Rama | Para qué | Ejemplo |
| --- | --- | --- |
| `feature/<nombre>` | Funciones nuevas | `feature/wake-word-ingles` |
| `fix/<nombre>` | Fallos | `fix/eco-voz` |
| `docs/<nombre>` | Documentación | `docs/contribuir` |
| `chore/<nombre>` | Mantenimiento | `chore/dependencias` |
| `release/X.Y.Z` | Preparar una versión | `release/0.3.0` |

## Cómo empezar

1. Abre un issue antes de un cambio grande, para hablarlo primero.
2. Haz un fork, clónalo y crea tu rama desde `main`:
   ```bash
   git switch main
   git pull
   git switch -c feature/mi-mejora
   ```
3. Haz el cambio y pasa las [comprobaciones](#comprobaciones) de la plataforma que tocas.
4. Abre un pull request contra `main`. Explica qué cambia, por qué y cómo lo has probado.

Un pull request, un tema. Si depende de otro que aún no está fusionado, dilo en la primera línea.

## Commits

En español y con el formato [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/): `tipo(ámbito): descripción`. El ámbito es opcional. La descripción va en infinitivo, en minúscula y sin punto final.

| Tipo | Cuándo |
| --- | --- |
| `feat` | Una función nueva |
| `fix` | Un fallo arreglado |
| `docs` | Solo documentación |
| `refactor` | Cambia el código, no lo que hace |
| `perf` | Va más rápido o gasta menos |
| `test` | Solo tests |
| `build` | Compilación, instaladores o dependencias |
| `chore` | Mantenimiento y versiones |

```
feat(seguridad): pedir permiso antes de eliminar nada
fix(voz): no cortar la última palabra
docs: explicar cómo se publica una versión
```

Si el cambio necesita contexto, cuenta el porqué en el cuerpo del commit. Los commits antiguos están en inglés y se quedan así.

## Comprobaciones

El repositorio no tiene CI en GitHub, a propósito: no añadas `.github/workflows`. Las comprobaciones se hacen en tu equipo y se cuentan en el pull request. Si algo no has podido probarlo, por ejemplo porque no tienes un Mac, dilo: es mejor que darlo por bueno.

### Mac

La app nativa, en `Sources/`. Hace falta macOS 26 y Swift 6.

```bash
swift build
swift test
./build.sh    # instala la app: pruébala si tocas audio, voz o interfaz
```

### Windows y Linux

La app de `windows/` (Electron + TypeScript). Hace falta Node.js 22 o posterior, y se puede desarrollar también en un Mac.

```bash
cd windows
npm install
npm run models    # una vez: modelos para los tests
npm test
npm run typecheck
npm run e2e       # la app entera, con un micrófono y un OpenClaw falsos
```

### Protección contra borrados

El complemento de OpenClaw de `guard/` es el mismo para los tres sistemas. Sus tests corren con los de `windows/`.

Si encuentras una forma de borrar que no detecta, añádela a `windows/test/main/guard.test.ts`. Añade también la orden normal más parecida, que no debe frenar. Para probarla de verdad, usa un OpenClaw y archivos de prueba, nunca los tuyos.

## Versiones

Mónica sigue [versionado semántico](https://semver.org/lang/es/), con un solo número para Mac, Windows y Linux. Mientras sea 0.x, sube el segundo número (0.**2**.0) con funciones nuevas o cambios que rompen algo, y el tercero (0.2.**1**) con arreglos.

Si tu pull request cambia algo que nota quien usa Mónica, añade una línea a [CHANGELOG.md](CHANGELOG.md), en «Sin publicar».

Las versiones las publica el autor. Hace falta un Mac, porque el `.dmg` no se puede generar en otro sistema, además de Node.js y `gh` con sesión iniciada:

1. Crea una rama `release/X.Y.Z` desde `main` y ejecuta `node scripts/version.mjs X.Y.Z`. Pone el número en `Resources/Info.plist` y en `windows/package.json`, y convierte «Sin publicar» del CHANGELOG en la entrada de la versión, con fecha. Revisa esa entrada y lleva la rama a `main` por pull request, como cualquier cambio.
2. Con `main` actualizado, ejecuta `scripts/release.sh --dry-run`. Pasa los tests del Mac y de `windows/`, el e2e, y genera los cuatro instaladores y las notas en `build/release/vX.Y.Z/`, sin publicar nada.
3. Si todo está bien, `scripts/release.sh`. Crea la etiqueta `vX.Y.Z` y la Release en GitHub con los instaladores, sus sumas SHA-256 y la entrada del CHANGELOG. Queda como la última versión en el lateral del repositorio. Con `--pre` se publica como versión previa.

## Pautas

- La lógica sin interfaz lleva tests y va en `Sources/VOLMVoiceCore` (Mac) y en `windows/src/core` (Windows y Linux). Las dos hacen lo mismo: si cambias una, cambia la otra y sus tests.
- Los textos de la app y la documentación van en español; los comentarios del código, en inglés.
- Todo lo que Mónica ofrece es gratis. No añadas servicios de pago ni claves obligatorias.
- Las voces no imitan a nadie: no subas voces clonadas de una persona sin su permiso.
- Sigue el estilo del código que ya existe.
- No subas fuentes de pago, claves ni datos personales.
- Para un fallo, adjunta las líneas relevantes del log (menú › Ver registro). Revísalas antes: el log guarda lo que le pides a Mónica.

## Licencia

VOLM Voice se publica bajo GPL-3.0. Al contribuir, aceptas que tu código se distribuya con esa licencia. Cualquier versión modificada que se distribuya debe seguir siendo abierta.
