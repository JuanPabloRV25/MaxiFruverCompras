# MaxiCompras

- [Aplicación](Aplicacion/)
- [Tareas aisladas](<Tareas aisladas/>)
- [Instrucciones para agentes](AGENTS.md)
- [Documentación de Obsidian](Agente/Documentacion/)
- [Mantenimiento del Portal](<Agente/Mantenimiento del Portal/>)

## Iniciar MaxiCompras en Windows

Necesitas Node.js 22 o posterior y los binarios de PostgreSQL 18. Desde la raíz del proyecto, abre PowerShell y ejecuta:

```powershell
Set-Location Aplicacion
npm ci
.\scripts\start-local.ps1 -Lan
```

Abre [MaxiCompras en el PC](http://127.0.0.1:8080/). En el iPhone, abre en Safari `http://IP-DEL-PC:8080/` con ambos equipos en la misma red de confianza. Puedes consultar la IPv4 del PC con `ipconfig` y agregar MaxiCompras a la pantalla de inicio desde Safari.

El primer inicio prepara una instancia PostgreSQL dedicada y un catálogo de ejemplo con Papa pastusa, Tomate y Cebolla. La base y su contraseña quedan en `Aplicacion/.local/`. PostgreSQL escucha en el puerto local 55432. El interruptor `-Lan` habilita el acceso a la planilla desde la red local mientras el servidor web está abierto.

Para cerrar el servidor web, pulsa **Ctrl+C** en su terminal. Para detener también PostgreSQL desde `Aplicacion`, ejecuta:

```powershell
& "$env:ProgramFiles\PostgreSQL\18\bin\pg_ctl.exe" -D (Resolve-Path '.local/postgres').Path stop -m fast
```

El esquema inicial está en `Aplicacion/db/001-inicial.sql`. El servidor usa Express y `pg`, y sirve la interfaz de HTML, CSS y JavaScript junto con la API.
