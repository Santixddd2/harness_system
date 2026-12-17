---
name: cs-creator
description: Construye y valida un objeto CS V1 a partir de un workspace de requisitos de Harness System. Úsala para formalizar arquitectura y módulos en Z, generar su grafo o localizar una compilación existente.
---

# CS-Creator

Lee [CS_CREATOR.md](descriptions/CS_CREATOR.md) para seguir el contrato y el procedimiento. Usa [REQUIREMENTS_WORKSPACE.md](descriptions/REQUIREMENTS_WORKSPACE.md) cuando necesites preparar el archivo de entrada.

- `HakuCs -run "/ruta/requisitos.md"` prepara el handoff. Si recibes `handoff_required`, continúa en la sesión del agente con el procedimiento de formalización y Z-Spec MCP. Usa la evidencia de las comprobaciones obligatorias para determinar el estado final.
- `HakuCs -getCompile "/ruta/requisitos.md"` consulta la ruta de la compilación existente en modo de solo lectura.

## CS-debug

Usa [DEBUG.md](descriptions/DEBUG.md) para diagnosticar comportamientos no deseados o refinar requerimientos y especificaciones de un CS existente.
