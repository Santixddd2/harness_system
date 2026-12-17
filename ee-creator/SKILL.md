---
name: ee-creator
description: Ejecuta o reanuda la implementación de un objeto CS V1 aprobado mediante Haku. Úsala para coordinar SAT, revisar resultados de ejecución o consultar la memoria persistente de un Harness.
---

# EE-Creator

Lee [EE_CREATOR.md](descriptions/EE_CREATOR.md) para resolver la configuración, el repositorio objetivo y los pasos de ejecución.

- `Haku -execute "/ruta/al/harness"` inicia o reanuda la ejecución con un CS aprobado. Si Haku solicita un SAT, sigue el handoff de la descripción y revisa el test contra la especificación antes de reanudar.
- `Haku -getmemory "/ruta/al/harness" -- 5` consulta hasta cinco intentos recientes en modo de solo lectura. Omite `-- 5` para consultar el estado completo.

## EE incremental

Usa `Haku --execute_pending "/ruta/al/harness"` para implementar cambios registrados por `HakuCs --publish`. Si hay un handoff de SAT, revisa la prueba y reanuda con el mismo comando. Consulta la sección [Execute pending changes](descriptions/EE_CREATOR.md#execute-pending-changes).
