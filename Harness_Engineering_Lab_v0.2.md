# Harness Engineering Lab

## Sistema generador de Harness orientado a métodos formales

**Estado:** desarrollo del primer prototipo experimental. MCP de z-spec instalado según el reporte del usuario; funcionamiento y artefactos actuales pendientes de comprobar.

**Versión del documento:** 0.2 — 5 de diciembre de 2026.

**Prioridad actual:** cerrar el primer ciclo PR + Mem → CS. Las fases posteriores se conservan como hoja de ruta, no como trabajo simultáneo.

**Objetivo:** construir una infraestructura capaz de generar, analizar, almacenar y utilizar especificaciones formales para dirigir la construcción de software mediante agentes de inteligencia artificial.

---

# 1. Arquitectura conceptual del sistema

Se distinguen dos objetos fundamentales:

- **Gen — Harness Generator:** infraestructura responsable de construir y configurar objetos Harness.
- **Har — Project Harness:** objeto producido por Gen para dirigir la construcción de una capacidad sistémica particular.

Gen constituye el software que se está desarrollando actualmente. Har constituye el producto generado por dicho software.

En el primer prototipo, Gen será implementado mediante lenguajes de programación convencionales, skills, agentes LLM y operadores deterministas.

La notación Z será utilizada principalmente para representar las especificaciones formales producidas por Gen.

La formalización del propio Gen mediante Z queda como una posible línea de trabajo posterior.

---

# 2. Arquitectura funcional y estructura del Harness

## 2.1. Núcleo de utilización

El núcleo funcional de un Harness está compuesto por tres objetos:

$$Har_{core}=(CS,CT,EE)$$

| Componente | Responsabilidad |
|---|---|
| CS | Especificaciones formales, arquitectura y dependencias: qué construir. |
| CT | Suites, scripts y verificador compuesto: cómo comprobarlo. |
| EE | Entorno de ejecución compartido: cómo coordinar y materializar la construcción. |

CS y CT se generan para una capacidad particular. EE es un motor reutilizable y configurable, compartido por distintos Harness, aunque cada ejecución mantiene su propia configuración y estado.

## 2.2. Generación y utilización

Se distinguen dos operadores semánticos principales:

- `Llm1` — CS-Creator: genera CS a partir de PR, demarcación y arquitectura.
- `Llm2` — CT-Creator: genera los artefactos de verificación a partir de CS y los parámetros de prueba.

La arquitectura funcional ampliada identifica cinco elementos centrales:

$$\mathcal F=(Llm_1,Llm_2,CS,CT,EE)$$

Esta tupla representa roles funcionales del framework, no cinco artefactos independientes que deban generarse para cada proyecto. No se requiere un `Llm3` para recrear EE en cada ejecución.

PR y Mem permanecen como contexto y memoria auxiliar de Gen, no como componentes del núcleo de procesamiento. El manifiesto persistente de Har puede conservar PR, las referencias versionadas a Mem y a EE, además de CS y CT. La antigua clasificación VF = {PR, Mem, CS, CT, EE} puede mantenerse como índice de fases de trabajo, pero no como definición del núcleo funcional.

## 2.3. Analogía conceptual con el procesador SM83 de Game Boy

El sistema se inspira en la organización de un procesador: EE interpreta unidades de construcción almacenadas en CS, coordina su materialización y consulta CT para comprobar los resultados.

| Concepto de referencia | Equivalente conceptual en el Harness |
|---|---|
| ROM | CS: especificaciones y grafo de construcción congelados durante la ejecución. |
| Instrucción | Unidad de construcción descrita mediante uno o varios esquemas Z. |
| CPU | EE: entorno de ejecución. |
| Unidad de control | Planificador principal y coordinación de agentes. |
| Contador de programa | Estado del recorrido del DAG; puede haber varias tareas listas. |
| Unidades de procesamiento | Agentes de implementación. |
| Memoria de trabajo | SRAM: estados, intentos, diagnósticos y resultados compartidos. |
| Unidad de verificación | CT: extensión propia del Harness, sin equivalente directo en la CPU SM83. |

```mermaid
flowchart TD
    PR[PR: problema y repositorio] --> L1[Llm1: CS-Creator]
    MEM[Mem: arquitecturas y demarcaciones] --> L1
    L1 --> CS[CS: especificaciones Z y DAG]
    CS --> L2[Llm2: CT-Creator]
    L2 --> CT[CT: suites y verificadores]
    CS --> EE[EE: motor de ejecución reutilizable]
    CT --> EE
    EE <--> SRAM[SRAM: estado de ejecución]
    EE --> P[Implementación candidata]
    P --> V[SAT Runner]
    CT --> V
    V -->|Diagnósticos y resultados| EE
```

La analogía no implica que Z sea un lenguaje de máquina ni que EE ejecute directamente los esquemas. Una especificación puede admitir varias implementaciones correctas; los agentes generan candidatos y CT proporciona evidencia de conformidad. La memoria SRAM del Harness es una abstracción de software, no memoria física de la consola.

## 2.4. Dos momentos del sistema

**Construcción:** Gen recibe PR, selecciona o recupera artefactos de Mem, genera CS y CT, analiza las especificaciones y congela los artefactos aceptados antes de implementar.

**Utilización:** EE consume CS y CT, dirige la construcción y registra resultados en SRAM. La ejecución puede corregir el código candidato, pero no alterar unilateralmente las especificaciones ni las pruebas aprobadas.

La construcción del Harness será incremental. Puede existir un Har parcialmente preparado mientras CS o CT permanezcan pendientes; la ejecución completa requiere que los artefactos obligatorios estén disponibles y aceptados.

---

# 3. PR — Problem and Repository

## 3.1. Definición

PR = (P, R)

PR constituye el objeto inicial del sistema y proporciona el contexto necesario para construir una capacidad sistémica.

### P — Prompt

Descripción en lenguaje natural del sistema o capacidad completa que el usuario desea implementar.

Puede contener:

- Objetivo.
- Requerimientos.
- Restricciones.
- Comportamientos esperados.
- Contexto funcional.

La solicitud original deberá conservarse para mantener la trazabilidad durante todas las fases posteriores.

### R — Repository

Referencia al repositorio objetivo sobre el que se desea implementar la capacidad.

Inicialmente será una cadena de texto que representa una ruta del sistema de archivos.

El repositorio deberá poder inspeccionarse durante la construcción de CS sin modificar su código fuente.

Para los primeros experimentos se utilizarán repositorios locales.

---

# 4. Mem — Harness Memory

## 4.1. Definición

Mem representa la memoria persistente y reutilizable del framework.

Inicialmente estará compuesta por:

Mem = (A_lib, D_lib)

Donde:

- A_lib: biblioteca de arquitecturas formalizadas.
- D_lib: biblioteca de criterios de demarcación.

## 4.2. Arquitecturas

Las arquitecturas serán almacenadas mediante especificaciones escritas en notación Z.

Una arquitectura podrá definir:

- Componentes.
- Capas.
- Responsabilidades.
- Interfaces.
- Relaciones permitidas.
- Restricciones estructurales.

Las arquitecturas podrán reutilizarse en distintos proyectos y capacidades sistémicas.

## 4.3. Criterios de demarcación

Un criterio de demarcación determina qué constituye una unidad completa de construcción o módulo.

Se consideran dos enfoques experimentales:

- Criterios expresados mediante lenguaje natural.
- Criterios expresados mediante lenguaje formal.

Por ejemplo, un criterio podría establecer que cada módulo debe representar una capacidad funcional completa compuesta por API, Service y Model.

En ese caso, las capas no deberán convertirse automáticamente en módulos independientes.

## 4.4. Recuperación de memoria

El agente deberá poder consultar arquitecturas y criterios existentes antes de generar nuevos artefactos.

En la primera versión se utilizará una estructura de archivos sencilla.

La identificación automática de equivalencias semánticas entre arquitecturas y criterios constituirá una funcionalidad experimental posterior.

No se introducirán bases de datos vectoriales ni mecanismos complejos de recuperación durante el primer prototipo.

---

# 5. CS — Construction Specification

## 5.1. Definición

CS constituye el objeto que representa formalmente aquello que deberá construirse.

CS = (A, M, G)

Donde:

- A: arquitectura formal del sistema.
- M: conjunto de módulos formalmente especificados.
- G: grafo de dependencias de construcción.

CS deberá producirse antes de comenzar la implementación del software objetivo.

## 5.2. Operador constructor

Se define el operador semántico:

$$Llm_1:\mathbb{PR}\times\mathbb D\times\mathbb A_{sel}\rightrightarrows\mathbb{CS}$$

Donde:

- PR: contexto inicial.
- D: criterio de demarcación seleccionado.
- A_sel: arquitectura seleccionada o descripción de una arquitectura nueva.

El operador será implementado mediante un LLM, una skill especializada y herramientas externas de análisis formal.

Se considera una relación potencialmente no determinista porque una misma entrada puede producir distintas especificaciones candidatas.

## 5.3. Arquitectura A

A será una especificación formal escrita en Z que determinará las restricciones estructurales del software objetivo.

Podrá recuperarse de Mem o construirse a partir de una descripción proporcionada por el usuario.

## 5.4. Módulos M

M = {m₁, m₂, ..., mₙ}

Cada módulo estará asociado a un conjunto de especificaciones formales.

mᵢ = (idᵢ, Sᵢ)

Donde:

- idᵢ: identificador único del módulo.
- Sᵢ: conjunto de especificaciones Z correspondientes al módulo.

Cada módulo podrá contener uno o varios archivos `.tex`.

Las especificaciones deberán describir las propiedades estructurales y comportamentales necesarias para construirlo.

## 5.5. Grafo de dependencias G

G = (V, E)

Donde:

- V: conjunto de identificadores de los módulos.
- E: relación dirigida de dependencias de construcción.

El grafo deberá satisfacer los siguientes invariantes:

- Todos los módulos tienen una representación en V.
- Todas las aristas conectan módulos existentes.
- No existen ciclos.
- La dirección de cada arista es prerrequisito → dependiente.
- No existen dependencias artificiales.

Se conservará un único grafo global por objeto CS.

El módulo especial `graph` deberá poseer una especificación formal de la estructura y comportamiento del grafo de construcción.

La instancia concreta del grafo se almacenará en `graph.json`.

El módulo `graph` será obligatorio y tendrá prioridad de construcción en EE. No tendrá prerrequisitos de construcción dentro del DAG. La prioridad se expresará mediante una política del planificador, sin añadir dependencias funcionales artificiales: los demás módulos esperarán su verificación inicial, incluso si no existe una arista directa.

`graph.tex` especificará los invariantes del grafo y los contratos de inicialización, incorporación de módulos y aristas, consulta de prerrequisitos y obtención de un orden topológico. La implementación será soporte del Harness, no código funcional del software objetivo salvo requerimiento explícito. El validador determinista comprobará la instancia `graph.json` en la fase CS. Esta política conserva la prioridad descrita en el documento original.

La implementación futura de graph no será necesaria para leer inicialmente `graph.json`.

## 5.6. Especificación global

La especificación formal completa del sistema estará constituida por:

- Especificación de arquitectura.
- Especificaciones particulares de los módulos.
- Restricciones y relaciones de composición global.

La unión de los archivos no garantiza por sí sola la composición semántica de sus esquemas.

Se utilizará un archivo `composition.tex` cuando sea necesario expresar formalmente las relaciones entre los módulos.

Un operador determinista ensamblará temporalmente las especificaciones para su análisis integrado.

Sea $S_A$ el conjunto de especificaciones de arquitectura, $S_i$ las especificaciones de cada módulo y $S_C$ las propiedades explícitas de composición:

$$S_{CS}=S_A\cup\bigcup_{m_i\in M}S_i\cup S_C\subseteq Syn_Z$$

Las propiedades de composición son parte de los artefactos asociados a CS; no introducen un cuarto componente conceptual. El manifiesto deberá permitir localizarlas. El orden de declaraciones Z puede diferir del DAG de construcción. `compose_specs.py` no deberá alterar las restricciones ni ocultar conflictos de nombres. El modelo de soporte `graph` y el modelo funcional podrán necesitar vistas de análisis distintas si el razonador no admite una única máquina de estados.

## 5.7. Análisis formal

CS-Creator utilizará las herramientas disponibles mediante z-spec MCP.

Se distinguirán:

- Análisis sintáctico.
- Comprobación de tipos.
- Satisfacibilidad de restricciones.
- Animación de modelos.
- Model checking.
- Análisis de consistencia global.

Las herramientas deberán utilizarse de acuerdo con sus capacidades reales.

Un resultado exitoso de análisis sintáctico y de tipos no constituye una demostración de corrección semántica. Se registrarán la herramienta, la propiedad evaluada, el alcance o límites de exploración y el resultado. Si el análisis no está soportado o no concluye, se informará explícitamente.

Este análisis pertenece a CS-Creator: comprueba el modelo formal antes de la construcción. CT, en cambio, comprobará implementaciones concretas respecto a ese modelo. El resultado de z-spec no sustituye las pruebas de CT.

## 5.8. Representación persistente

Estructura propuesta:

```text
CS/
├── cs.json
├── architecture.tex
├── composition.tex
├── graph.json
└── modules/
    ├── graph/
    │   └── graph.tex
    ├── M001/
    │   └── specification.tex
    └── M002/
        └── specification.tex
```

El manifiesto cs.json contendrá las referencias a los artefactos que componen CS.

También se conservarán los metadatos mínimos necesarios para identificar la solicitud original, la arquitectura, la demarcación y los resultados del análisis formal.

---

# 6. CT — Construction Tests

## 6.1. Definición

CT representa los artefactos destinados a comprobar que las implementaciones producidas satisfacen las especificaciones contenidas en CS.

$$Llm_2: \mathbb{CS}\times\mathbb N^+\rightrightarrows\mathbb{CT}$$

`nPr` establece la cantidad objetivo de pruebas por especificación o propiedad verificable. La cantidad no equivale a cobertura ni a suficiencia. Si una propiedad necesita un análisis distinto de pruebas de entradas y salidas, deberá identificarse y tratarse explícitamente.

## 6.2. Estructura

Cada unidad de verificación estará compuesta inicialmente por:

$$ct_i=(Sui_i,Scr_i)$$

### Sui — Test Suite

Artefacto estructurado, inicialmente en JSON, que contiene:

- Identificador de prueba y referencia a la especificación o propiedad evaluada.
- Módulo o módulos relacionados.
- Precondiciones y datos de entrada.
- Resultado esperado y estado posterior esperado, cuando corresponda.
- Preparación del entorno y datos de prueba necesarios.

### Scr — Test Script

Programa responsable de ejecutar las pruebas y comparar los resultados obtenidos con los esperados. El lenguaje dependerá del software objetivo; JavaScript podrá utilizarse inicialmente para contratos HTTP y APIs.

Los scripts deberán emitir resultados estructurados y diagnósticos que puedan consumir el SAT Runner y EE. Los resultados esperados se derivarán de las especificaciones aceptadas, no de observar primero la salida de la implementación candidata.

## 6.3. Sat — Relación de satisfacción individual

Siguiendo la definición de lenguaje de especificación de Wing:

$$L=\langle Syn,Sem,Sat\rangle$$

- `Syn`: dominio de expresiones bien formadas.
- `Sem`: dominio de posibles objetos semánticos, incluidos los que incumplen la especificación.
- `Sat`: relación de satisfacción entre expresiones y objetos semánticos.

Sea $S=\{\sigma_1,\ldots,\sigma_n\}$ el conjunto finito de especificaciones obligatorias de CS. Para cada $\sigma_i$ se define la función característica particular:

$$Sat_i:Sem\to\{0,1\},\qquad Sat_i(p)=\chi_{Sat}(\sigma_i,p)$$

$Sat_i(p)=1$ si el objeto semántico satisface $\sigma_i$ y $0$ en caso contrario.

Cuando `p` represente código concreto, se necesita una interpretación o una proyección hacia el dominio semántico de la especificación. Las expresiones siguientes suponen un modelo semántico común o las proyecciones apropiadas para cada especificación. Las propiedades del módulo de soporte `graph` se evalúan sobre sus artefactos correspondientes, no sobre una API funcional que no contiene ese soporte.

## 6.4. Sat compuesto

La satisfacción global de una implementación respecto al conjunto completo de especificaciones obligatorias viene dada por:

$$Sat_S(p)=\bigwedge_{i=1}^{n}Sat_i(p)$$

La condición matemática de satisfacción es:

$$Sat_S(p)=1\iff \forall i\in\{1,\ldots,n\}:Sat_i(p)=1$$

Para valores booleanos también puede expresarse como $Sat_S(p)=\prod_{i=1}^{n}Sat_i(p)$.

Deben incluirse las propiedades arquitectónicas, particulares, de soporte e integración que resulten obligatorias. Una especificación puede requerir múltiples comprobaciones; la asociación entre especificaciones y verificadores no tiene que ser uno a uno.

## 6.5. V — Realización computacional de Sat

La relación matemática Sat no es necesariamente computable en general. Se distingue de los verificadores ejecutables $V_i$, que intentan comprobar propiedades específicas y producen evidencia de conformidad.

$$V_i:Code\to\{PASS,FAIL,UNKNOWN\}$$

- `PASS`: las comprobaciones previstas se superaron.
- `FAIL`: se detectó un incumplimiento de una propiedad comprobada.
- `UNKNOWN`: no pudo completarse o interpretarse una comprobación (por ejemplo, por error de infraestructura, timeout o falta de soporte).

Superar una suite finita no demuestra automáticamente que $Sat_i(p)=1$ para todos los comportamientos posibles. El alcance de cada resultado deberá quedar explícito.

## 6.6. SAT Runner — Script de verificación global

CT-Creator generará las unidades de verificación y su registro de asociación con las especificaciones de CS. El SAT Runner será un script determinista común del framework, reutilizado por todos los CT; no se regenerará mediante LLM para cada capacidad.

El script deberá:

1. Leer el conjunto de especificaciones obligatorias desde CS y el registro de verificadores de CT.
2. Seleccionar los verificadores aplicables al módulo, conjunto de módulos o sistema completo.
3. Ejecutar los scripts sobre la misma versión candidata del software, controlando su preparación y aislamiento cuando sea necesario.
4. Recuperar los resultados individuales y conservar diagnósticos.
5. Comprobar la trazabilidad y que cada propiedad obligatoria del alcance tenga verificadores previstos y ejecutados.
6. Agregar los resultados y devolver un resultado estructurado a EE.

Para verificadores booleanos exactos y completos, el agregador equivale a la conjunción. En el prototipo se aplicará la siguiente política:

| Condición | Resultado global |
|---|---|
| Al menos un incumplimiento confirmado | `FAIL` |
| Sin `FAIL`, pero con algún `UNKNOWN`, prueba omitida, suite vacía o propiedad obligatoria sin cobertura | `UNKNOWN` |
| Todos los verificadores obligatorios ejecutados con `PASS` y cobertura de registro completa | `PASS` |

La cobertura de registro significa que existen comprobaciones asociadas a las propiedades obligatorias; no significa cobertura exhaustiva de sus comportamientos. Un error al ejecutar el verificador no debe interpretarse automáticamente como incumplimiento del software.

## 6.7. Estructura completa y asociación entre módulos y pruebas

$$CT=(T,V_{Global})$$

- $T$: conjunto de unidades individuales de verificación, con su asociación explícita a las especificaciones.
- $V_{Global}$: operador de ejecución y agregación, representado mediante una referencia al SAT Runner reutilizable y su configuración.

Para cada módulo se define un subconjunto $T_i\subseteq T$, y para propiedades arquitectónicas y de integración se define $T_{global}$:

$$T=T_{global}\cup\bigcup_{m_i\in M}T_i$$

La unión reúne unidades de verificación; la conjunción combina resultados. Una prueba puede pertenecer a varios subconjuntos y no debe ejecutarse redundantemente sin necesidad.

El SAT Runner podrá verificar un módulo antes de liberar sus dependientes o evaluar el sistema completo al finalizar. Las pruebas globales que aún no sean ejecutables deberán permanecer pendientes, nunca considerarse aprobadas por una comprobación local.

## 6.8. Operador constructor e independencia

`Llm2` identificará las propiedades verificables, generará las suites y scripts particulares, y vinculará cada comprobación a una versión aceptada de CS. No reconstruirá el SAT Runner por proyecto.

Las especificaciones y pruebas se construirán y revisarán antes de implementar el módulo correspondiente. Los agentes constructores no podrán modificarlas unilateralmente para conseguir resultados exitosos. Si se detecta una deficiencia en una prueba o una especificación, su revisión deberá ser explícita y versionada.

Los oráculos ejecutables, contratos avanzados y pruebas de refinamiento constituyen ampliaciones posteriores. El primer CT deberá demostrar la generación y ejecución de pruebas independientes con diagnósticos fiables.

---

# 7. EE — Execution Environment

## 7.1. Definición

EE constituye el entorno responsable de coordinar la construcción del software a partir de CS y CT. Es el procesador conceptual del Harness: consume las especificaciones congeladas y consulta los verificadores.

$$EE(CS,CT,p_0)\rightsquigarrow p_f$$

Aquí $p_0$ es el estado inicial del repositorio y $p_f$ es la implementación final candidata. El objetivo matemático ideal es $Sat_S(p_f)=1$; la condición operacional de aceptación del prototipo es $V_{CT}(p_f)=PASS$ conforme a las comprobaciones previstas. No deben confundirse.

Se propone:

EE = (Me, Conf)

Donde:

- Me: motor de ejecución reutilizable.
- Conf: configuración particular de ejecución.

Conf = (Nagentes, Nesfuerzo)

Donde:

- Nagentes: cantidad máxima de agentes disponibles.
- Nesfuerzo: configuración del esfuerzo de razonamiento de los agentes.

Los límites de intentos y otros parámetros de ejecución deberán definirse antes de implementar el ciclo de corrección. La configuración inicial de la versión secuencial utilizará un agente activo como máximo. Cada ejecución tendrá su propia SRAM; compartir el motor EE no implica compartir los estados de distintos proyectos.

## 7.2. Constructor de EE

Se propone una distinción entre:

- Construcción inicial del motor Me.
- Configuración de Me para un Harness particular.

Por tanto, EE podrá obtenerse mediante un operador de configuración:

$$ConfigureEE:\mathbb{CS}\times\mathbb{CT}\times\mathbb{Conf}\to\mathbb{EE}$$

El motor será reutilizable entre diferentes proyectos.

No deberá reconstruirse completamente mediante un LLM para cada capacidad.

## 7.3. Planificador

El motor utilizará G para determinar qué módulos están disponibles para construcción.

Un módulo solamente podrá comenzar cuando sus prerrequisitos hayan alcanzado el estado de verificación requerido. El módulo de soporte `graph` tendrá prioridad inicial: EE leerá `graph.json` con infraestructura existente, construirá y comprobará graph antes de liberar las tareas funcionales. Un resultado `UNKNOWN` del SAT Runner no libera dependientes. Las comprobaciones globales se ejecutarán sobre la versión final candidata.

El planificador será responsable de:

- Seleccionar tareas disponibles.
- Asignar agentes.
- Limitar la concurrencia.
- Administrar resultados.
- Ejecutar verificadores.
- Determinar reintentos.
- Resolver estados de bloqueo.
- Finalizar la ejecución.

## 7.4. SRAM — Shared Runtime Memory

SRAM constituirá la memoria compartida de una ejecución particular.

Inicialmente será representada mediante un archivo JSON.

Deberá almacenar, como mínimo:

- Identificador del módulo.
- Agente asignado.
- Estado de construcción.
- Intentos consumidos.
- Resultado de las pruebas.
- Diagnósticos.
- Referencias a los artefactos producidos.

Los estados iniciales serán:

- PENDING.
- READY.
- RUNNING.
- VERIFYING.
- VERIFIED.
- PAUSED.
- FAILED.
- BLOCKED.

El motor principal será responsable de coordinar las escrituras sobre SRAM.

Los agentes deberán comunicar sus resultados al motor, evitando escrituras concurrentes no controladas sobre el mismo archivo.

## 7.5. Modelo conceptual de agentes

Los agentes podrán interpretarse conceptualmente como hilos de ejecución coordinados por un planificador.

Esta analogía no implica que deban implementarse mediante hilos del sistema operativo.

Un agente podrá conservar su contexto cuando sea conveniente para construir módulos relacionados.

La reutilización del contexto deberá considerarse una estrategia de optimización, no una condición necesaria para garantizar la corrección del sistema.

Los agentes sin tareas pendientes podrán finalizar o quedar disponibles para nuevas asignaciones.

## 7.6. Ciclo de ejecución

Cada módulo seguirá inicialmente el siguiente ciclo:

1. Recuperar especificaciones.
2. Recuperar pruebas.
3. Construir implementación candidata.
4. Ejecutar verificadores.
5. Analizar resultados.
6. Corregir errores cuando corresponda.
7. Registrar el estado.
8. Liberar módulos dependientes si la construcción ha sido verificada.

El número de intentos deberá estar limitado. Ante `FAIL`, EE podrá corregir el candidato según el diagnóstico. Ante `UNKNOWN`, deberá identificar el bloqueo de verificación y no tratarlo como aprobación. No deberá alterar CS o CT para superar las pruebas.

La primera versión de EE será secuencial. La ejecución paralela se incorporará después de verificar el funcionamiento del ciclo básico.

---

# 8. Plan de desarrollo

Cada componente o actividad de integración constituirá una fase de desarrollo dividida en documentación e implementación. PR y Mem son fases de preparación; CS y CT incluyen la construcción de Llm1 y Llm2, respectivamente; EE es infraestructura compartida.

Una fase solamente se considerará cerrada cuando satisfaga sus criterios de finalización.

### Punto de partida — sprint de cierre de CS

Trabajar una tarea a la vez. Antes de empezar CT, completar este recorrido corto; las tareas de las fases siguientes amplían los detalles y no son actividades simultáneas.

- [ ] S01. Inventariar `cs-creator/descriptions/`, `cs-creator/scripts/`, memoria y configuración MCP; anotar qué existe, qué funciona y qué falta. No reescribir componentes que ya funcionen.
- [ ] S02. Ejecutar el MCP real de z-spec sobre un ejemplo mínimo válido, otro con error de tipos y otro con restricciones incompatibles. Conservar resultados y límites del análisis.
- [ ] S03. Preparar un PR ficticio y seleccionar una arquitectura y demarcación sencillas.
- [ ] S04. Revisar `CS_CREATOR.md` y comprobar que la skill genera las especificaciones por módulo y `graph.tex` sin modificar el repositorio objetivo.
- [ ] S05. Probar `compose_specs.py` con dependencias de declaración y restricciones globales; probar `validate_cs.py` con grafos válidos e inválidos.
- [ ] S06. Ejecutar la skill de extremo a extremo: producir `cs.json`, `architecture.tex`, especificaciones de módulos, composición cuando corresponda y `graph.json`, junto con evidencia real de análisis.
- [ ] S07. Revisar el resultado y cerrar CS o dejar identificado el único bloqueo que impide su cierre.

**Experimento inicial sugerido:** una API ficticia de gestión de tareas (crear, consultar y completar), sin integraciones externas ni datos de trabajo. Mantener CT y EE fuera de este experimento.

---

## Fase 1 — PR

### Documentación

- [ ] Definir el contrato de entrada de PR.
- [ ] Establecer el formato de la solicitud original.
- [ ] Definir las restricciones de acceso al repositorio.

### Implementación

- [ ] Definir una representación JSON sencilla de PR.
- [ ] Comprobar la existencia y accesibilidad del repositorio.
- [ ] Conservar la solicitud original sin modificaciones.
- [ ] Integrar PR como entrada de CS-Creator.
- [ ] Probar PR utilizando un repositorio ficticio.

### Criterio de finalización

El sistema puede recibir una capacidad en lenguaje natural y una ruta de repositorio válida, conservar ambas y proporcionarlas a CS-Creator.

No se necesita una skill independiente para PR durante el primer prototipo.

---

## Fase 2 — Mem

### Documentación

- [ ] Definir el formato de almacenamiento de arquitecturas.
- [ ] Definir el formato de los criterios de demarcación.
- [ ] Establecer reglas de reutilización y modificación.
- [ ] Documentar la diferencia entre una arquitectura genérica y su instancia particular.

### Implementación

- [ ] Crear memory/architectures/.
- [ ] Crear memory/demarcations/.
- [ ] Formalizar una primera arquitectura API–Service–Model.
- [ ] Definir un primer criterio de demarcación funcional.
- [ ] Analizar la arquitectura mediante z-spec.
- [ ] Permitir que CS-Creator recupere los artefactos seleccionados.
- [ ] Comprobar que la generación de CS no modifica los originales.

### Criterio de finalización

CS-Creator puede recuperar y reutilizar una arquitectura y un criterio de demarcación previamente almacenados.

La selección manual será suficiente para el primer prototipo.

---

## Fase 3 — CS

### Documentación obligatoria

- [ ] Leer la documentación de z-spec relativa a CLI y MCP.
- [ ] Identificar las herramientas MCP disponibles en la instalación.
- [ ] Aprender la sintaxis básica de Z.
- [ ] Aprender declaraciones, tipos, conjuntos y relaciones.
- [ ] Aprender esquemas estructurales y comportamentales.
- [ ] Aprender composición de esquemas.
- [ ] Aprender a ejecutar las comprobaciones de fuzz.
- [ ] Aprender animación y model checking con ProB.
- [ ] Comprender las limitaciones del fragmento Z soportado por ProZ.

### Documentación complementaria

- [ ] Estudiar los fundamentos del método B necesarios para comprender ProB.
- [ ] Estudiar generación de obligaciones de demostración.
- [ ] Investigar Lux y su posible utilidad para visualizar modelos.

Estos temas no deberán bloquear la implementación inicial.

### Implementación A — Infraestructura existente

- [ ] Revisar CS_CREATOR.md.
- [ ] Verificar el descubrimiento de la skill por Codex.
- [ ] Ejecutar una herramienta real del MCP de z-spec.
- [ ] Analizar una especificación Z mínima correctamente formada.
- [ ] Introducir un error sintáctico y comprobar su detección.
- [ ] Introducir un error de tipos y comprobar su detección.
- [ ] Construir un modelo con restricciones incompatibles.
- [ ] Intentar detectar su incompatibilidad mediante las herramientas semánticas disponibles.

### Implementación B — Construcción de módulos

- [ ] Integrar PR como entrada.
- [ ] Recuperar arquitectura y criterio de demarcación.
- [ ] Analizar el repositorio en modo lectura.
- [ ] Generar un primer conjunto de módulos.
- [ ] Generar especificaciones estructurales y comportamentales por módulo.
- [ ] Comprobar las especificaciones mediante z-spec.
- [ ] Establecer un ciclo limitado de diagnóstico y corrección.

### Implementación C — Grafo de construcción

- [ ] Crear la especificación formal de graph.
- [ ] Definir la dirección de las dependencias.
- [ ] Inferir dependencias a partir de las especificaciones.
- [ ] Generar graph.json.
- [ ] Verificar la correspondencia entre nodos y módulos.
- [ ] Verificar la ausencia de ciclos.
- [ ] Probar la detección de referencias inexistentes.
- [ ] Obtener un orden topológico válido.
- [ ] Definir la prioridad de construcción de graph.
- [ ] Comprobar que graph no tiene prerrequisitos y que su prioridad puede respetarse sin inventar aristas funcionales.
- [ ] Comprobar módulos independientes y dependencias múltiples.

### Implementación D — Composición global

- [ ] Revisar el script compose_specs.py.
- [ ] Definir una convención común para los archivos Z.
- [ ] Comprobar el orden de las declaraciones formales.
- [ ] Generar composition.tex.
- [ ] Ensamblar temporalmente las especificaciones.
- [ ] Ejecutar las comprobaciones globales disponibles.
- [ ] Probar dos especificaciones válidas individualmente cuya composición sea incompatible.
- [ ] Registrar qué propiedades globales fueron comprobadas y cuáles permanecen pendientes.

### Implementación E — Persistencia y validación

- [ ] Generar cs.json.
- [ ] Revisar validate_cs.py.
- [ ] Verificar la existencia de los artefactos referenciados.
- [ ] Verificar los invariantes del objeto CS.
- [ ] Conservar los reportes del análisis formal.
- [ ] Evitar la sobrescritura accidental de objetos existentes.
- [ ] Comprobar que el repositorio objetivo permanece sin modificaciones.

### Criterio de finalización

A partir de una capacidad ficticia, un repositorio, una arquitectura y un criterio de demarcación, el sistema genera un objeto CS completo.

El objeto contiene especificaciones Z, grafo de construcción, manifiesto y evidencia de las comprobaciones realizadas.

El sistema debe distinguir entre un CS aceptado según las comprobaciones obligatorias y un candidato cuyo análisis permanece inconcluso.

---

## Fase 4 — CT

### Documentación

- [ ] Estudiar los mecanismos de generación de pruebas de z-spec.
- [ ] Estudiar Test Template Framework.
- [ ] Estudiar diseño por contrato.
- [ ] Estudiar pruebas basadas en propiedades.
- [ ] Revisar la bibliografía sobre generación de pruebas desde especificaciones.
- [ ] Definir la diferencia entre satisfacción matemática y verificación computacional.
- [ ] Definir el contrato de Sui.
- [ ] Definir el contrato de Scr.
- [ ] Formalizar Sat individual y Sat compuesto; distinguirlos de V y de sus resultados.
- [ ] Definir la asociación muchos a muchos entre especificaciones y verificadores.
- [ ] Definir el contrato del SAT Runner, sus alcances y política de agregación PASS/FAIL/UNKNOWN.
- [ ] Definir qué propiedades son obligatorias y cómo registrar cobertura y omisiones.

### Implementación A — Primera suite

- [ ] Crear CT_CREATOR.md.
- [ ] Definir la skill CT-Creator.
- [ ] Recuperar las especificaciones de un módulo de CS.
- [ ] Identificar sus propiedades verificables.
- [ ] Generar casos válidos e inválidos.
- [ ] Generar casos frontera.
- [ ] Construir la suite JSON.
- [ ] Generar un script ejecutor.
- [ ] Definir un registro mínimo de CT con referencias a las especificaciones de CS, suites y scripts; vincularlo a la versión de CS.

### Implementación B — Verificación

- [ ] Ejecutar las pruebas sobre una implementación correcta de referencia.
- [ ] Ejecutar las pruebas sobre una implementación deliberadamente incorrecta.
- [ ] Comprobar la detección de incumplimientos.
- [ ] Registrar los resultados.
- [ ] Establecer la asociación entre pruebas y especificaciones.
- [ ] Implementar un SAT Runner reutilizable que ejecute verificadores y agregue sus resultados.
- [ ] Implementar la selección por módulo y la ejecución global.
- [ ] Comprobar cobertura de registro y detección de suites vacías, verificadores omitidos y propiedades sin cubrir.
- [ ] Emitir diagnósticos estructurados consumibles por EE.
- [ ] Probar todos PASS, un FAIL, un UNKNOWN, mezcla de FAIL y UNKNOWN, y error de infraestructura.
- [ ] Verificar que la suite detecta una implementación deliberadamente incorrecta y que el resultado global corresponde a los resultados individuales.

### Implementación C — Composición

- [ ] Generar CT para múltiples módulos.
- [ ] Construir pruebas de integración.
- [ ] Incorporar comprobaciones arquitectónicas.
- [ ] Proteger las pruebas contra modificaciones no autorizadas.
- [ ] Probar una propiedad de integración que falle aunque las pruebas particulares superen sus comprobaciones.
- [ ] Incorporar comprobaciones de la futura implementación de soporte graph, separadas de las funcionales.

### Criterio de finalización

A partir de CS, el sistema produce suites y scripts ejecutables con trazabilidad por especificación. El SAT Runner reutilizable permite distinguir una implementación que supera las comprobaciones de otra que incumple propiedades explícitamente especificadas, y detecta verificaciones inconclusas o sin cobertura. Puede ejecutar comprobaciones por módulo y globales. La aceptación no equivale a una demostración universal de Sat.

La generación de oráculos ejecutables mediante Lean quedará como ampliación posterior.

---

## Fase 5 — EE

### Documentación

- [ ] Definir el contrato del motor de ejecución reutilizable y su configuración por Harness.
- [ ] Definir la interfaz entre EE y el SAT Runner.
- [ ] Definir la frontera entre CS/CT inmutables y SRAM mutable.
- [ ] Definir la inicialización y prioridad del módulo graph sin dependencia circular.
- [ ] Definir los estados de los módulos.
- [ ] Definir las transiciones permitidas.
- [ ] Definir la estructura de SRAM.
- [ ] Definir los criterios de disponibilidad de tareas.
- [ ] Definir la política de reintentos.
- [ ] Definir el comportamiento ante errores y bloqueos.
- [ ] Estudiar ejecución programática de agentes Codex.

### Implementación A — Motor secuencial

- [ ] Leer CS.
- [ ] Leer CT.
- [ ] Leer graph.json.
- [ ] Inicializar SRAM.
- [ ] Obtener un orden topológico válido.
- [ ] Seleccionar graph como primer módulo de soporte y comprobarlo antes de liberar tareas funcionales.
- [ ] Invocar al agente constructor.
- [ ] Ejecutar las pruebas correspondientes mediante SAT Runner.
- [ ] Procesar PASS, FAIL y UNKNOWN; impedir que los resultados inconclusos liberen dependientes.
- [ ] Registrar el resultado.
- [ ] Implementar el ciclo limitado de corrección.
- [ ] Liberar los módulos dependientes.
- [ ] Ejecutar las pruebas globales mediante el SAT Runner sobre el candidato final.
- [ ] Comprobar que los agentes no modificaron CS ni CT aceptados.
- [ ] Finalizar la ejecución.

### Implementación B — Recuperación

- [ ] Persistir el estado después de cada transición.
- [ ] Recuperar una ejecución interrumpida.
- [ ] Evitar reconstruir módulos ya verificados sin justificación.
- [ ] Identificar módulos bloqueados.
- [ ] Registrar errores y agotamiento de intentos.

### Implementación C — Concurrencia

- [ ] Identificar módulos independientes disponibles.
- [ ] Instanciar múltiples agentes.
- [ ] Limitar la cantidad de agentes activos.
- [ ] Centralizar las escrituras sobre SRAM.
- [ ] Aislar cambios concurrentes sobre el repositorio.
- [ ] Detectar conflictos de implementación.
- [ ] Integrar los resultados.
- [ ] Reutilizar el contexto de agentes cuando resulte conveniente.

### Criterio de finalización

EE puede construir secuencialmente una capacidad compuesta por varios módulos, respetando el grafo y ejecutando las pruebas definidas por CT.

La versión paralela constituirá una ampliación posterior, no una condición para cerrar el primer prototipo.

---

## Fase 6 — Integración de Gen

### Documentación

- [ ] Definir el flujo completo de construcción de un Harness.
- [ ] Definir el formato persistente del objeto Har.
- [ ] Definir las interfaces entre PR, Mem, Llm1, Llm2, CS, CT y EE.
- [ ] Documentar los tres componentes del núcleo y los cinco roles funcionales de la arquitectura ampliada.
- [ ] Documentar los criterios de aceptación global.

### Implementación

- [ ] Integrar PR y Mem con CS-Creator.
- [ ] Integrar CS con CT-Creator.
- [ ] Configurar EE utilizando CS y CT, sin reconstruir el motor ni el SAT Runner para cada capacidad.
- [ ] Construir un Harness completo.
- [ ] Ejecutarlo sobre una capacidad ficticia.
- [ ] Comprobar la persistencia de los artefactos.
- [ ] Reutilizar una arquitectura en una segunda capacidad.
- [ ] Reutilizar el mismo EE y SAT Runner con un CS y CT diferentes, manteniendo SRAM separadas.
- [ ] Registrar tiempos, errores, intentos y consumo de recursos.
- [ ] Documentar las limitaciones encontradas.

### Criterio de finalización

El sistema recibe una capacidad en lenguaje natural y produce un Harness capaz de especificarla, generar sus pruebas y dirigir su implementación.

---

# 9. Alcance del primer prototipo

Se consideran obligatorios:

- PR funcional.
- Memoria basada en archivos.
- CS-Creator.
- Integración con z-spec MCP.
- Especificaciones Z por módulo.
- Grafo de construcción.
- Composición y análisis formal.
- CT-Creator básico, con trazabilidad por especificación.
- SAT Runner reutilizable, con ejecución local y global y agregación de resultados.
- EE secuencial reutilizable, con SRAM por ejecución y sin regeneración del motor.

Se consideran ampliaciones posteriores:

- Equivalencia automática entre arquitecturas.
- Criterios de demarcación formalizados automáticamente.
- Recuperación semántica avanzada de memoria.
- Oráculos ejecutables mediante Lean.
- Demostraciones de refinamiento.
- EE paralelo.
- Reutilización avanzada de contextos de agentes.
- Formalización del propio Gen.

---

# 10. Principio de desarrollo

No comenzar la implementación de una fase posterior mientras el entregable mínimo de la fase actual permanezca sin comprobar.

Cada fase deberá producir artefactos concretos, pruebas reproducibles y evidencia de funcionamiento.

La investigación teórica deberá realizarse en función de los problemas encontrados durante la construcción.

El objetivo inicial no es obtener una infraestructura completa ni matemáticamente perfecta, sino un primer sistema funcional que permita evaluar experimentalmente las hipótesis del Harness Engineering Lab.

---

# 11. Referencias de consulta por fase

| Fase | Recurso | Uso |
|---|---|---|
| Fundamentos | [Wing — A Specifier’s Introduction to Formal Methods](https://www.cs.columbia.edu/~wing/publications/Wing90a.pdf) | Syn, Sem, Sat y abstracción. |
| CS | [Using Z](https://www.cs.cmu.edu/~15819/zedbook.pdf) | Consultar sintaxis, esquemas y composición según necesidad. |
| CS | [z-spec](https://github.com/punt-labs/z-spec) | Contratos de herramientas CLI/MCP y ejemplos. |
| CS | [ProZ](https://prob.hhu.de/proz/) | Animación, model checking y limitaciones de Z. |
| CT | [R2E](https://proceedings.mlr.press/v235/jain24c.html) | Generación de pruebas y entornos de verificación. |
| CT | [Clover](https://arxiv.org/abs/2310.17807) | Generación de código con verificación en ciclo cerrado. |

Consultar las referencias según la fase en curso, no como una lista de lecturas obligatorias previa a construir.

**Nota de alcance:** este documento es una hoja de ruta actualizada, no una auditoría del repositorio local ni una certificación de las herramientas instaladas. Las casillas se mantienen pendientes hasta que exista evidencia de ejecución.
