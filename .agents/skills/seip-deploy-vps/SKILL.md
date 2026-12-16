---
name: seip-deploy-vps
description: >-
  Workflow and invariants for @seip/nextjs VPS packaging and SSH/SCP deployment
  (`npx seip deploy`, `ecosystem.config.cjs`, `nginx.conf`, PM2, Certbot, and WSL E2E testing).
  Activate when modifying core/cli/deploy.js, core/cli/ecosystem.js, or core/cli/nginx.js.
---

# Deploy VPS (`npx seip deploy`)

## Invariantes críticos
1. **Carpeta versionada con puntos**: `deploy/<version>/` (ej. `deploy/0.0.1/`) sanitizada por `sanitizeVersion()` para ser segura en Windows y Linux, más el archivo comprimido `deploy/<app>-<version>.tar.gz`.
2. **Ruta remota fija**: `/var/www/<appName>` por defecto, para no cambiar rutas de Nginx (`root /var/www/<appName>/public;`) ni de PM2 en cada despliegue.
3. **Separación `bindHost` vs SSH `host`**: `ecosystem.config.cjs` siempre enlaza Next.js a `127.0.0.1` (`options.bindHost || env.HOST || "127.0.0.1"`). Nunca propagar la IP SSH (`options.host`) al `HOSTNAME` del servidor Next.js.
4. **Preservación de datos de producción**: Al extraer en la VPS, `remote-deploy.sh` siempre respalda y restaura `.env*`, `database/`, `logs/` y `public/uploads/` para jamás pisar la BD ni los secretos existentes.
5. **Saltos de línea LF**: `buildRemoteDeployScript()` siempre emite `\n` (nunca `\r\n`) para ejecutarse limpiamente en Ubuntu/Debian desde Windows.
6. **Nginx existente**: Si `/etc/nginx/sites-available/<domain>` ya existe, soporta `keep` (solo recargar), `update` (backup `.bak` + `nginx -t` con rollback automático si falla + reload) y `edit` (`$EDITOR` + `nginx -t` + reload).
7. **Sin secretos ni binarios ajenos**: el `.env` de `.next/standalone` se excluye salvo `--include-env`; los paquetes nativos win32/darwin se eliminan y se listan en `nativeReinstall` para reinstalarlos en Linux; un binario `go-routes-*` no-ELF aborta el empaquetado.
8. **Permisos y limpieza**: `umask 022` + `tar --no-same-owner --no-same-permissions --no-overwrite-dir`; `sudo` solo si el usuario no puede crear/escribir `$REMOTE_DIR`; archivos de la release anterior listados en `.seip-release-files` se borran si ya no existen.
9. **Migraciones en la VPS**: `database/migrations`/`seeds` viajan en `.seip-release/` (porque `database/` se preserva) y se aplican con el CLI completo copiado en `node_modules/@seip/nextjs`.
10. **Rutas relativas para tar**: crear el `.tar.gz` con `cwd: deploy/` (GNU tar de Git Bash interpreta `C:\\...` como host remoto) y lanzar `npm` con `shell: true` en Windows.
11. **Autenticación SSH segura**: Nunca guardar contraseñas en `.seip-deploy.json` ni pasarlas por argumentos CLI. Agrupar la transferencia en 1 `scp` y 1 `ssh -t` para minimizar prompts interactivos en Windows OpenSSH.

## Prueba real con WSL
Cuando se cambie `core/cli/deploy.js`, validar localmente:
- Tests unitarios: `node --test test/bootstrap_deploy_desktop.test.js`
- Prueba end-to-end contra WSL Ubuntu (`sshd` + `pm2`): desplegar `0.0.1` y recargar `0.0.2` sobre `/tmp/...`, verificando respuesta HTTP en `127.0.0.1:<port>` y preservación de `.env` y `database/`.
