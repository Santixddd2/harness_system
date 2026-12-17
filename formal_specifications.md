# Harness System — Especificación matemática y arquitectónica

**Versión 0.1.** El modelo estructural de Construction Specification (CS) está desarrollado en esta versión. La validación automática de la sintaxis y los tipos Z está pendiente.

Las fórmulas entre delimitadores de matemáticas son explicaciones en notación matemática convencional y se muestran en la vista previa de Markdown de VS Code. Los bloques de texto marcados como `latex` contienen párrafos Z en marcado LaTeX, en orden de declaración y con referencia implícita a la biblioteca matemática estándar de Z. Los identificadores de los tipos, esquemas y atributos se escriben en inglés. [Matemáticas en Markdown de VS Code](https://code.visualstudio.com/docs/languages/markdown#_math-formula-rendering) · [Marcado LaTeX de Z en CZT](https://czt.sourceforge.net/latex/index.html)

## 1. Introducción

### 1.1. Contexto y motivación

Un modelo de lenguaje utilizado para construir software puede producir resultados diferentes con una misma entrada. El Harness conserva esa libertad de generación y proporciona medios para orientar, controlar y comprobar sus resultados. Combina especificaciones estructuradas y formales, artefactos de soporte, algoritmos deterministas, mecanismos independientes de verificación, restricciones arquitectónicas y un entorno de ejecución controlado. Varias implementaciones pueden ser admisibles para una misma capacidad si cada una satisface las especificaciones aplicables.

### 1.2. Definición conceptual

El Harness es una infraestructura computacional que transforma intenciones expresadas en lenguaje natural en artefactos y especificaciones. Proporciona mecanismos para comprobar propiedades de esos artefactos y de las implementaciones respecto de las especificaciones, y administra un entorno de ejecución capaz de generar implementaciones candidatas. Construir el Harness consiste en preparar esa infraestructura y sus artefactos para una capacidad. Utilizarlo consiste en aplicar el soporte disponible para construir y verificar el software objetivo.

### 1.3. Lenguaje, significado y satisfacción

Siguiendo el marco conceptual de Wing, un lenguaje de especificación se caracteriza por el triple siguiente. [Wing (1990), *A Specifier's Introduction to Formal Methods*](https://www.cs.columbia.edu/~wing/publications/Wing90a.pdf)

$$
\mathcal L=\langle Syn,Sem,Sat\rangle,
\qquad Sat\subseteq Syn\times Sem.
$$

- $Syn$ es el dominio sintáctico. Una **especificación** $\sigma\in Syn$ es una expresión admisible en el lenguaje.
- $Sem$ es el dominio semántico. Un **especificando** $x\in Sem$ es un objeto del tipo que la especificación puede describir, como un estado, una implementación interpretada o una traza de ejecución.
- $Sat$ es la relación de satisfacción. El **conjunto de especificandos** de $\sigma$ contiene los objetos que la satisfacen.

$$
\llbracket \sigma \rrbracket_{\mathcal L}
=\{x\in Sem\mid(\sigma,x)\in Sat\}.
$$

La función característica es total como objeto matemático.

$$
\begin{aligned}
\chi_{Sat}&:Syn\times Sem\to\{0,1\},\\
\chi_{Sat}(\sigma,x)&=
\begin{cases}
1,&(\sigma,x)\in Sat,\\
0,&(\sigma,x)\notin Sat.
\end{cases}
\end{aligned}
$$

La **validez sintáctica** comprueba que la expresión está bien formada. En Z, la comprobación estática de tipos añade condiciones de compatibilidad entre las expresiones y sus operandos. La **interpretación semántica** establece qué significa la expresión en el modelo y cómo se representan los objetos de interés en ese dominio. La **satisfacción** afirma que un objeto interpretado cumple la especificación. La **verificación computacional** usa un procedimiento para aportar evidencia acerca de esa afirmación, con el alcance y las hipótesis del procedimiento. La existencia de $\chi_{Sat}$ como función de conjuntos no implica que exista un algoritmo total que la calcule para todos sus argumentos.

Las especificaciones **estructurales** caracterizan objetos, atributos, relaciones e invariantes, como la integridad de las referencias de un grafo. Las especificaciones **comportamentales** caracterizan transiciones, resultados o trazas, como la relación entre el estado anterior y el posterior de una operación.

## 2. Niveles de formalización

| Nivel | Lenguaje y objeto descrito |
| --- | --- |
| Infraestructura Harness | $\mathcal L_H=\langle Syn_H,Sem_H,Sat_H\rangle$. Esta especificación usa Z para describir los objetos, invariantes y relaciones del Harness. Los contratos de sus operadores se incorporarán en Workspace B. |
| Capacidad de software | $\mathcal L_C=\langle Syn_C,Sem_C,Sat_C\rangle$. El Harness organiza y puede producir especificaciones cuyas interpretaciones describen el software objetivo o su construcción. |

Ambos niveles pueden reutilizar la gramática de Z. En el primero, un especificando puede ser una instancia de CS. En el segundo, puede ser una implementación candidata o una ejecución de su proceso de construcción. El Harness reutiliza un lenguaje de especificación existente, inicialmente Z, para las distintas capacidades.

## 3. Organización de la especificación

**Workspace A — Objects and Invariants.** Define los tipos abstractos de datos, sus atributos, composición, relaciones e invariantes estructurales. Es el alcance principal de esta versión.

**Workspace B — Operators and Contracts.** Describe operadores individuales y compuestos, sus dominios y codominios, y las precondiciones y poscondiciones que aplican a la construcción, validación y utilización del Harness. Incluye operadores deterministas y semánticos. La sección 9 introduce este espacio.

La separación entre A y B pertenece a la metodología del Harness. Z permite expresar estructuras y operaciones dentro de una misma especificación.

## 4. Workspace A — El objeto Harness

### 4.1. Variables de fase y composición

El conjunto de nombres de variables de fase de soporte y la composición conceptual del Harness son:

$$
VF=\{PR,CS,CT,EE\},
\qquad H=(PR,CS,CT,EE).
$$

| Nombre conceptual | Campo Z | Tipo en esta versión |
| --- | --- | --- |
| PR · Prompt and Repository | `pr` | `PROMPTREPOSITORY` |
| CS · Construction Specification | `cs` | Esquema `ConstructionSpecification` |
| CT · Construction Tests | `ct` | `CONSTRUCTIONTESTS` |
| EE · Execution Engine | `ee` | `EXECUTIONENGINE` |

Los símbolos de $VF$ son etiquetas. Los campos Z son variables tipadas y cada instancia de $H$ asigna a esos campos valores de sus tipos correspondientes. El tipo libre `SupportPhase` representa las cuatro etiquetas en Z. Los tres tipos básicos representan los valores abstractos de PR, CT y EE.

```latex
\begin{zed}
[ PROMPTREPOSITORY, CONSTRUCTIONTESTS, EXECUTIONENGINE ]
\end{zed}

\begin{zed}
SupportPhase ::= phasePR | phaseCS | phaseCT | phaseEE
\end{zed}
```

### 4.2. Niveles acumulativos de soporte

$$
\begin{aligned}
H_0&=(PR),\\
H_1&=(PR,CS),\\
H_2&=(PR,CS,CT),\\
H_3&=(PR,CS,CT,EE).
\end{aligned}
$$

Los paréntesis de $H_0$ indican una configuración de un solo componente. Cada nivel es un esquema con una signatura distinta que incluye los campos del nivel anterior. La definición Z de los cuatro niveles, incluido el esquema `Harness` para $H=H_3$, aparece en la sección 8.3 después de la declaración de CS. Los niveles indican qué soporte se encuentra disponible en cada configuración. Son propios de esta arquitectura. La escala de soporte estudiada por Zhong y Zhu sirve de antecedente conceptual y utiliza definiciones experimentales distintas. [Zhong y Zhu, *AI Harness Engineering*](https://arxiv.org/pdf/2605.13357)

### 4.3. Construcción y utilización

- **Momento I · Construcción del Harness.** Se generan o recuperan artefactos, se componen y se validan para preparar una instancia de la configuración de soporte elegida.
- **Momento II · Utilización del Harness.** Se emplea el soporte disponible para construir candidatos, verificar propiedades y, cuando corresponda, corregir el software objetivo. El Execution Engine es infraestructura reutilizable. La preparación de una capacidad puede vincularse a una implementación existente de EE.

### 4.4. Unidad de persistencia

Cada Harness representa una capacidad sistémica o un subsistema coherente de un proyecto. Un proyecto puede mantener varios Harness que compartan arquitecturas, convenciones y recursos. La unidad debe poder versionarse, reutilizarse, especializarse y componerse. Un requerimiento nuevo puede modificar artefactos de una capacidad existente y reutilizar los componentes válidos para la revisión resultante. La identidad persistente, la resolución de versiones y los contratos de evolución se desarrollarán cuando se especifiquen esos mecanismos.

## 5. Relación entre el Harness y el lenguaje de la capacidad

**CS** reúne las especificaciones de la capacidad y los artefactos necesarios para organizar su construcción. El conjunto de expresiones formales asociadas es $S\subseteq Syn_C$.

**CT** agrupa mecanismos computacionales que comprueban propiedades relacionadas con las especificaciones. Conceptualmente, el verificador $i$ tiene un dominio de pares sobre los que está definido.

$$
D_i\subseteq Syn_C\times Sem_C,
\qquad v_i:D_i\to\{0,1,\bot\}.
$$

Los valores $1$ y $0$ indican, respectivamente, un resultado favorable o desfavorable para la comprobación concreta. $\bot$ indica que el procedimiento no pudo establecer el resultado, por ejemplo, porque agotó su presupuesto. Un par fuera de $D_i$ queda fuera del alcance del verificador. El alcance de una prueba puede limitarse a ciertos casos o propiedades. Vincular su resultado a $Sat_C$ para una especificación completa requiere justificar la relación entre la comprobación, la especificación y el modelo del candidato.

**EE** proporciona el entorno para generar candidatos y administrar su ejecución. Cada candidato admitido para evaluación debe tener una interpretación $c\in Sem_C$ del tipo requerido por la especificación. Los valores producidos por EE recorren, en general, solo una parte del dominio semántico.

Cuando todas las especificaciones de $S$ se evalúan sobre un mismo dominio de implementaciones, el conjunto de implementaciones admisibles es:

$$
C_S=\{c\in Sem_C\mid\forall \sigma\in S,\ (\sigma,c)\in Sat_C\}.
$$

El Harness orienta la búsqueda de candidatos hacia $C_S$. Un $C_S$ vacío expresa que las especificaciones no son conjuntamente satisfacibles en ese dominio. La definición del conjunto no garantiza que el Harness encuentre un miembro cuando exista.

En CS pueden coexistir especificaciones de **producto**, interpretadas sobre el software terminado, y de **proceso**, interpretadas sobre una ejecución, un plan o evidencia de construcción, según el modelo adoptado. Para expresar ambas familias en $\mathcal L_C$ puede usarse una unión etiquetada de dominios sintácticos y semánticos. Cada relación de satisfacción se aplica a pares de su familia. Si $S$ mezcla familias, la definición de $C_S$ se aplica a la parte evaluable sobre la implementación. La admisibilidad conjunta requiere interpretar también la construcción y comprobar las especificaciones de proceso sobre esa interpretación. Los dominios semánticos concretos y la interpretación de candidatos o trazas dependen de la capacidad.

## 6. Construction Specification — CS

### 6.1. Composición y procedencia

CS especifica qué construir, qué arquitectura respetar, cómo delimitar unidades de trabajo y qué precedencias existen entre ellas.

$$
\begin{aligned}
CS&=(R,A,D,Q,M,G),\\
Input_{CS}&=(R,A,D,Q),\\
Derived_{CS}&=(M,G).
\end{aligned}
$$

$R$ es Requirement, $A$ es Architecture, $D$ es Demarcation, $Q$ es Output Constraints, $M$ es la colección de módulos y $G$ es Dependency Graph. $Input_{CS}$ es una tupla ordenada de artefactos de entrada. $Derived_{CS}$ agrupa los artefactos derivados. La relación de derivación se reserva para Workspace B. El modelo estructural fija las condiciones que debe cumplir un resultado completo.

### 6.2. Expresiones formales asociadas

Un artefacto puede entenderse como un par $a_i=(d_i,S_i)$, con datos estructurados $d_i$ y expresiones formales asociadas $S_i$. La unión recupera todas las expresiones asociadas a CS.

$$
S=S_R\cup S_A\cup S_D\cup S_Q\cup S_M\cup S_G
\subseteq Syn_C.
$$

Los subconjuntos pueden solaparse y cualquiera puede estar vacío. Los vínculos de cada artefacto conservan el contexto aunque $S$ reúna una sola copia de cada expresión. $S_M$ agrega las expresiones asociadas a todos los módulos. $S_R$ incluye las expresiones de alcance general del requerimiento y las que se asocian a capacidades concretas.

### 6.3. Tipos y supuestos de representación

```latex
\begin{zed}
[ TEXT, PATH, REQUIREMENTID, ARCHITECTUREID, ARCHNODEID,
  DEMARCATIONID, OUTPUTCONSTRAINTSID, MODULEID ]
\end{zed}

\begin{zed}
[ PRODUCTSPEC, PROCESSSPEC ]
\end{zed}

\begin{zed}
Specification ::= productSpec \ldata PRODUCTSPEC \rdata
                 | processSpec \ldata PROCESSSPEC \rdata
\end{zed}

\begin{schema}{AssociatedSpecifications}
  specifications : \finset Specification
\end{schema}
```

- `TEXT` y `PATH` son tipos básicos para textos y rutas físicas declaradas. La calidad del texto, la sintaxis de rutas y la existencia de archivos quedan fuera de esos tipos. Los tipos de identificador distinguen las categorías de objeto y tratan cada identificador como un valor opaco.
- Las colecciones de artefactos, referencias, declaraciones descriptivas y expresiones adjuntas se modelan como finitas para representar una revisión concreta. Se admiten colecciones vacías cuando el esquema no exige elementos. La suficiencia de los contenidos es una cuestión aparte.
- Las colecciones indexadas usan funciones finitas. La clave de cada entrada es su identificador y el esquema exige que coincida con el identificador declarado en el valor. La unicidad es local a la colección.
- `PRODUCTSPEC` y `PROCESSSPEC` son tipos abstractos de expresiones del nivel $\mathcal L_C$. El tipo libre `Specification` distingue los dos contextos de interpretación dentro del modelo de $\mathcal L_H$. Representar una expresión con uno de esos tipos presupone que se ha interpretado como expresión admisible para ese contexto. El modelo de CS no analiza su sintaxis ni incorpora su relación de satisfacción.

## 7. Artefactos de CS

Los ejemplos de esta sección usan una capacidad ficticia de consulta de catálogo. Ilustran los tipos y las relaciones del modelo.

### 7.1. Requirement — R

**Definición semántica.** Expresa el objetivo funcional y las capacidades que el software debe proporcionar a partir de la intención original y de la documentación que la respalda.

**Responsabilidad.** Proporcionar a CS una descripción funcional que sirva para evaluar la pertinencia de los módulos y de sus resultados esperados.

**Tipos.** `REQUIREMENTID` identifica el artefacto. `TEXT` representa el objetivo y las descripciones de las capacidades. `PRODUCTSPEC` permite asociar expresiones formales del producto a cada capacidad.

**Esquema Z.**

```latex
\begin{schema}{Requirement}
  AssociatedSpecifications \\
  requirementId : REQUIREMENTID \\
  objective : TEXT \\
  capabilities : TEXT \ffun (\finset PRODUCTSPEC)
\end{schema}
```

**Atributos.** `requirementId` es el identificador y `objective` expresa el propósito. Cada clave de `capabilities` es una capacidad descrita en lenguaje natural. Su valor es el conjunto de expresiones formales asociadas. `specifications` agrupa expresiones asociadas al requerimiento en general.

**Invariantes.** Para cada capacidad presente existe exactamente un conjunto asociado, que puede ser vacío. Un texto fuera del dominio de la función corresponde a una capacidad ausente. Usar el texto como clave agrupa las asociaciones de una misma descripción literal. La fidelidad a la intención y a la evidencia debe revisarse semánticamente antes de incorporar capacidades o compromisos nuevos.

**Relaciones.** Los módulos describen las capacidades que implementan y pueden desglosar una capacidad del requerimiento. La versión actual permite esa relación conceptual y deja abierta la trazabilidad explícita.

**Persistencia y reutilización.** El identificador permite reconocer el requerimiento dentro del ámbito que lo administra. Su revisión puede actualizarse junto con los artefactos afectados por un cambio de objetivo o capacidades.

**Ejemplo conceptual.** La capacidad «consultar el catálogo» puede asociarse a una expresión Z sobre los resultados de la consulta. La capacidad «consultar el detalle de un elemento» puede quedar inicialmente descrita en lenguaje natural, con un conjunto de expresiones vacío.

**Decisiones pendientes.** Identidad estable de capacidades entre revisiones y forma de registrar la evidencia que respalda cada capacidad.

### 7.2. Architecture — A

**Definición semántica.** Describe la estructura arquitectónica que debe respetar el software, mediante componentes con responsabilidades, rutas y relaciones dirigidas permitidas.

**Responsabilidad.** Establecer el contexto arquitectónico y el ámbito de referencias de los módulos de CS.

**Tipos.** `ARCHITECTUREID` identifica una arquitectura, `ARCHNODEID` identifica un nodo dentro de ella y `PATH` representa una ruta física asociada. El grafo usa una relación binaria sobre identificadores de nodos.

**Esquemas Z y relación derivada.**

```latex
\begin{schema}{ArchitectureNode}
  nodeId : ARCHNODEID \\
  description, responsibility : TEXT \\
  outgoing : \finset ARCHNODEID \\
  paths : \finset PATH
\end{schema}

\begin{schema}{Architecture}
  AssociatedSpecifications \\
  architectureId : ARCHITECTUREID \\
  name, description : TEXT \\
  nodes : ARCHNODEID \ffun ArchitectureNode
\where
  \forall key : \dom nodes @
    ((nodes~key).nodeId = key \land
     (nodes~key).outgoing \subseteq \dom nodes)
\end{schema}

\begin{axdef}
  architectureEdges : Architecture \fun (ARCHNODEID \rel ARCHNODEID)
\where
  \forall a : Architecture @
    architectureEdges~a =
      \{ source, target : \dom a.nodes |
         target \in (a.nodes~source).outgoing @ source \mapsto target \}
\end{axdef}
```

**Atributos.** `architectureId`, `name` y `description` identifican y documentan la arquitectura. `nodes` indexa los componentes. Cada nodo declara `nodeId`, `description`, `responsibility`, los destinos de `outgoing` y las rutas de `paths`.

**Invariantes.** Cada identificador indexa un único nodo y toda referencia de salida resuelve dentro de la misma arquitectura. El grafo dirigido tiene como vértices el dominio de `nodes` y como aristas el valor derivado de `architectureEdges`. Dada la relación $E_A$ de un valor de $A$, las referencias entrantes a $v$ son $\{u\mid (u,v)\in E_A\}$. Se conservan como dato las referencias salientes. El esquema admite ciclos y deja la admisibilidad arquitectónica de un ciclo concreto a la arquitectura del proyecto.

**Relaciones.** Los módulos seleccionan nodos de esta arquitectura. Una arista de $A$ expresa un vínculo permitido entre componentes y carece de significado de precedencia entre módulos.

**Persistencia y reutilización.** Una misma arquitectura puede compartirse entre varios Harness. La integridad de referencias se evalúa contra el valor de la arquitectura incluido en cada revisión de CS.

**Ejemplo conceptual.** Los nodos `CatalogApi` y `CatalogStore` pueden declarar una relación permitida de API a almacenamiento. La referencia entrante de `CatalogStore` se obtiene del grafo.

**Decisiones pendientes.** Convención de rutas, reglas arquitectónicas particulares sobre vínculos y forma de fijar la revisión compartida de la arquitectura.

### 7.3. Demarcation — D

**Definición semántica.** Representa los criterios con los que se delimita y descompone una capacidad sistémica en unidades de construcción.

**Responsabilidad.** Orientar la elección de límites y responsabilidades de los módulos y servir de referencia para revisar la descomposición.

**Tipos.** `DEMARCATIONID` identifica el artefacto y `TEXT` representa un criterio descriptivo.

**Esquema Z.**

```latex
\begin{schema}{Demarcation}
  AssociatedSpecifications \\
  demarcationId : DEMARCATIONID \\
  criteria : \finset TEXT
\end{schema}
```

**Atributos.** `demarcationId` identifica la demarcación. `criteria` contiene los criterios declarados. `specifications` permite adjuntar expresiones formales cuando exista una interpretación adecuada.

**Invariantes.** Los criterios forman un conjunto finito de textos. El tipo establece su representación estructural. Determinar si un criterio se aplica o si la descomposición lo cumple requiere interpretar su contenido.

**Relaciones.** Los criterios de $D$ orientan la derivación de $M$ a partir del requerimiento, la arquitectura y las restricciones de salida. El cumplimiento semántico queda a cargo de una revisión o de un futuro contrato con una semántica definida.

**Persistencia y reutilización.** Los criterios pueden conservarse entre revisiones o reutilizarse en capacidades con una política de descomposición compatible.

**Ejemplo conceptual.** «Agrupar en el mismo módulo los cambios necesarios para entregar una operación de consulta verificable» describe un criterio que requiere interpretar los cambios y qué significa entregar la operación.

**Decisiones pendientes.** Cuáles criterios podrán formalizarse, en qué dominio y con qué evidencia se evaluarán.

### 7.4. Output Constraints — Q

**Definición semántica.** Declara los entregables esperados y las restricciones aplicables al software objetivo o al proceso de construcción.

**Responsabilidad.** Establecer qué resultados debe producir la construcción y bajo qué condiciones deben obtenerse.

**Tipos.** `OUTPUTCONSTRAINTSID` identifica el artefacto. `TEXT` representa entregables y restricciones en lenguaje natural. Las expresiones adjuntas usan las etiquetas de producto o proceso de `Specification`.

**Esquema Z.**

```latex
\begin{schema}{OutputConstraints}
  AssociatedSpecifications \\
  outputConstraintsId : OUTPUTCONSTRAINTSID \\
  deliverables : \finset TEXT \\
  productConstraints, processConstraints : \finset TEXT
\end{schema}
```

**Atributos.** `deliverables` enuncia las salidas esperadas. `productConstraints` describe condiciones sobre el producto. `processConstraints` describe condiciones sobre su construcción. Una obligación con efectos en ambos ámbitos se puede documentar en ambos conjuntos y formular por separado para el dominio de cada obligación.

**Invariantes.** Los entregables y las restricciones de cada ámbito son conjuntos finitos. La asignación estructural a uno de los campos expresa el ámbito declarado. Su adecuación al significado del texto requiere revisión.

**Relaciones.** Las restricciones de producto refuerzan las de $R$ y $A$ en lo que resulte aplicable. Las de proceso pueden orientar la producción y validación de $M$ y $G$ y el uso de EE.

**Persistencia y reutilización.** Las convenciones de entrega y las restricciones de proceso pueden compartirse entre capacidades. La aplicabilidad de las restricciones de producto se comprueba para la capacidad que las adopta.

**Ejemplo conceptual.** El entregable es una interfaz de consulta. Una restricción de producto pide conservar la interfaz pública existente. Una restricción de proceso exige registrar la evidencia de las comprobaciones efectuadas durante la construcción.

**Decisiones pendientes.** Modelo de entregables, trazabilidad entre restricciones y expresiones formales y representación de la evidencia de proceso.

### 7.5. Module — M

**Definición semántica.** Un módulo es una unidad delimitada de construcción con un objetivo, alcance y comportamiento esperado. Puede involucrar uno o varios componentes arquitectónicos.

**Responsabilidad.** Convertir la descomposición de la capacidad en unidades identificables y vinculables a la arquitectura y al grafo de precedencia.

**Tipos.** `MODULEID` identifica un módulo dentro de CS y `ARCHNODEID` identifica sus referencias arquitectónicas. `TEXT` representa objetivo, capacidades, alcance, comportamiento y restricciones.

**Esquemas Z.**

```latex
\begin{schema}{Module}
  AssociatedSpecifications \\
  moduleId : MODULEID \\
  name, objective : TEXT \\
  capabilities : \finset TEXT \\
  architectureNodes : \finset ARCHNODEID \\
  implementationScope, expectedBehavior : TEXT \\
  constraints : \finset TEXT
\end{schema}

\begin{schema}{Modules}
  entries : MODULEID \ffun Module
\where
  \forall key : \dom entries @ (entries~key).moduleId = key
\end{schema}
```

**Atributos.** `moduleId` identifica la unidad y `name` la nombra. `objective` y `capabilities` describen su propósito. `architectureNodes` delimita sus vínculos arquitectónicos. `implementationScope` delimita el trabajo, `expectedBehavior` describe el comportamiento y `constraints` recoge restricciones locales. `specifications` permite asociar expresiones formales al módulo.

**Invariantes.** Cada identificador figura a lo sumo una vez en `entries` y coincide con el identificador del módulo indexado. La pertenencia de `architectureNodes` al dominio de la arquitectura se comprueba en el esquema compuesto. Las precedencias se obtienen de $G$.

**Relaciones.** Los módulos se derivan de las entradas de CS. Sus referencias apuntan a nodos de $A$ y sus identificadores constituyen el conjunto de vértices de $G$. Las capacidades de módulo pueden tener una granularidad más fina que las de $R$.

**Persistencia y reutilización.** Un módulo puede recuperarse o especializarse en otra revisión. Su incorporación exige comprobar las referencias y la integración en el grafo de destino.

**Ejemplo conceptual.** `ExposeCatalogQuery` implementa la interfaz de consulta en `CatalogApi`. Si necesita que exista antes `BuildCatalogReadModel`, esa precedencia se expresa en $G$.

**Decisiones pendientes.** Trazabilidad entre capacidades de módulos y requerimiento, y representación más precisa del alcance y de los contratos de comportamiento.

### 7.6. Dependency Graph — G

**Definición semántica.** Representa las precedencias directas de construcción entre módulos. En $G=(V,E)$, $V$ contiene sus identificadores y $E\subseteq V\times V$.

**Responsabilidad.** Determinar qué módulos deben estar disponibles antes de construir otros y establecer qué secuencias respetan esas precedencias.

**Tipos.** El conjunto finito de vértices y la relación dirigida emplean `MODULEID`. Una arista $(u,v)$ se lee «$u$ es prerrequisito directo de $v$».

**Esquema Z.**

```latex
\begin{schema}{DependencyGraph}
  AssociatedSpecifications \\
  vertices : \finset MODULEID \\
  edges : MODULEID \rel MODULEID
\where
  edges \subseteq vertices \cross vertices \\
  \forall v : vertices @ (v, v) \notin (edges\plus)
\end{schema}
```

**Atributos.** `vertices` representa $V$ y `edges` representa $E$. Se conserva el conjunto de vértices para incluir módulos que no aparecen en ninguna arista.

**Invariantes.** Toda arista conecta vértices existentes. La clausura transitiva $E^+$ recoge caminos de longitud positiva y la condición de aciclicidad excluye los caminos de un vértice a sí mismo.

$$
\forall v\in V,\quad(v,v)\notin E^+.
$$

El DAG admite varias raíces, vértices aislados y componentes desconectados. Solo se declaran precedencias justificadas por la construcción. La forma del grafo permite detectar ciclos y referencias inválidas. Determinar si una arista está justificada exige evidencia sobre la construcción de los módulos.

**Relaciones.** CS impone $V=\operatorname{dom}(M.\mathrm{entries})$. Los vértices de $G$ son unidades de construcción, mientras que los del grafo de $A$ son componentes del software. $\prec$ definido por $u\prec v\iff (u,v)\in E^+$ es un orden parcial estricto. Agregar las parejas $(v,v)$ da el orden parcial reflexivo en $V$. Una secuencia topológica es una extensión total de ese orden y puede haber varias. La ejecución concurrente de módulos incomparables requiere además comprobar posibles conflictos de recursos, efectos y cambios compartidos.

**Persistencia y reutilización.** El grafo se conserva junto a la revisión de los módulos cuyos identificadores usa. Una descomposición revisada requiere volver a comprobar la correspondencia y la aciclicidad.

**Ejemplo conceptual.** `BuildCatalogReadModel` precede a `ExposeCatalogQuery`. Un tercer módulo independiente, `DocumentCatalogExamples`, puede ser un vértice aislado. Ambas posiciones del módulo aislado, antes o después de la secuencia de los otros dos, respetan la precedencia declarada.

**Decisiones pendientes.** Evidencia mínima para incorporar una arista y criterios de concurrencia adicionales a la precedencia.

## 8. Composición e invariantes globales

### 8.1. Esquema de Construction Specification

```latex
\begin{schema}{ConstructionSpecification}
  requirement : Requirement \\
  architecture : Architecture \\
  demarcation : Demarcation \\
  outputConstraints : OutputConstraints \\
  modules : Modules \\
  dependencyGraph : DependencyGraph
\where
  dependencyGraph.vertices = \dom modules.entries \\
  \forall m : \ran modules.entries @
    m.architectureNodes \subseteq \dom architecture.nodes
\end{schema}
```

Los esquemas de los componentes aportan sus invariantes locales, incluida la unicidad de claves, la resolución de las referencias salientes de $A$ y la aciclicidad de $G$. La composición exige además que cada referencia arquitectónica de un módulo resuelva en $A$ y que los módulos y vértices coincidan exactamente. Junto con la restricción sobre los extremos de las aristas, la igualdad de vértices garantiza que cada dependencia señale módulos existentes. Los identificadores de $R$, $A$, $D$ y $Q$ identifican un objeto de su tipo en esta composición. La unicidad entre ejemplares de esos artefactos en un proyecto corresponde al futuro modelo de persistencia.

Para una instancia de CS y sus colecciones finitas, la unicidad de claves, la resolución de referencias, la correspondencia de vértices y la aciclicidad admiten comprobaciones estructurales. Esas comprobaciones no establecen que se cubran las capacidades de $R$, que $M$ satisfaga los criterios de $D$, que las precedencias sean necesarias o suficientes, ni que los entregables respeten todas las restricciones de $Q$. Esas propiedades requieren una interpretación y la evidencia correspondiente.

### 8.2. Recuperación de expresiones asociadas

`associatedExpressions` define la unión $S$ de la sección 6.2 a partir de los componentes. Con las expresiones de cada capacidad etiquetadas como producto, la unión incluye también las que están asociadas al requerimiento en general.

```latex
\begin{axdef}
  associatedExpressions : ConstructionSpecification \fun (\power Specification)
\where
  \forall c : ConstructionSpecification @
    associatedExpressions~c =
      c.requirement.specifications
      \cup (productSpec \limg \bigcup (\ran c.requirement.capabilities) \rimg)
      \cup c.architecture.specifications
      \cup c.demarcation.specifications
      \cup c.outputConstraints.specifications
      \cup \bigcup \{ m : \ran c.modules.entries @ m.specifications \}
      \cup c.dependencyGraph.specifications
\end{axdef}
```

### 8.3. Esquemas del Harness y de los niveles de soporte

```latex
\begin{schema}{HarnessLevelZero}
  pr : PROMPTREPOSITORY
\end{schema}

\begin{schema}{HarnessLevelOne}
  HarnessLevelZero \\
  cs : ConstructionSpecification
\end{schema}

\begin{schema}{HarnessLevelTwo}
  HarnessLevelOne \\
  ct : CONSTRUCTIONTESTS
\end{schema}

\begin{schema}{HarnessLevelThree}
  HarnessLevelTwo \\
  ee : EXECUTIONENGINE
\end{schema}

\begin{zed}
Harness == HarnessLevelThree
\end{zed}
```

En Z, incluir un esquema incorpora su signatura y su predicado. Así, una configuración de nivel superior restringida a los campos de un nivel inferior satisface el esquema de ese nivel. Cualquier configuración que incluye `cs` exige un valor que satisface `ConstructionSpecification`.

## 9. Workspace B — Operators and Contracts

| Familia | Papel previsto |
| --- | --- |
| Operadores individuales | Construir, recuperar o preparar un artefacto concreto. |
| Operadores compuestos | Construir una variable de fase a partir de los artefactos y relaciones que la componen. |
| Operadores de validación | Comprobar condiciones estructurales o aportar evidencia sobre propiedades semánticas de su dominio. |
| Operadores globales | Coordinar la preparación de una configuración del Harness o su utilización para construir y verificar candidatos. |

Un artefacto puede construirse mediante un operador semántico que usa un LLM y recibe lenguaje natural o contexto estructurado, mediante un operador determinista con entradas suficientemente estructuradas o mediante construcción manual. El resultado admisible de cualquiera de esos mecanismos pertenece al mismo esquema del artefacto. Un operador semántico puede modelarse con una relación de resultados posibles o, cuando se especifique cómo asignar probabilidades, con un mecanismo probabilístico. Un operador determinista puede modelarse con una función total si cubre todo el dominio declarado o con una función parcial si solo está definido bajo ciertas condiciones.

Sean $\mathcal R$, $\mathcal A$, $\mathcal D$ y $\mathcal Q$ los conjuntos de valores admitidos por los esquemas de los artefactos de entrada. Sea $\mathcal{CS}$ el conjunto de valores admitidos por el esquema compuesto. La firma provisional, abreviada arquitectónicamente como $B_{CS}:(R,A,D,Q)\rightrightarrows CS$, es:

$$
B_{CS}:\mathcal R\times\mathcal A\times\mathcal D\times\mathcal Q
\rightrightarrows\mathcal{CS}.
$$

Cada $Input_{CS}$ es una tupla del dominio de entrada. La flecha representa una relación que puede admitir cero, una o varias salidas por entrada. En el contrato futuro, la precondición delimitará las entradas para las que la construcción debe estar definida. La poscondición relacionará esas entradas con la salida, incluida la correspondencia con los artefactos de entrada y las obligaciones de la derivación que lleguen a formularse. Los algoritmos y los esquemas operacionales se definirán aparte.

## 10. Decisiones pendientes

| Tema | Decisión por tomar |
| --- | --- |
| PR | Precisar cómo se representa la intención y cómo se identifica el estado del repositorio que le da contexto. |
| CT | Definir los dominios de verificación, el significado y la fuerza de los resultados, y la evidencia que se conserva. |
| EE | Definir el modelo del entorno, cómo se obtienen e interpretan candidatos y qué contexto de ejecución se registra para reproducibilidad. |
| CS | Definir las reglas de identidad y revisión, la trazabilidad entre artefactos y los criterios semánticos de derivación y aceptación. |
| Operadores | Fijar entradas, precondiciones, poscondiciones, resultados indeterminados o fallidos y condiciones para su composición. |

Quedan pendientes el análisis sintáctico y la comprobación automática de tipos de los bloques Z. Para esa validación, los bloques pueden extraerse en su orden y someterse a un analizador como CZT con la biblioteca `standard_toolkit`. La comprobación estática de tipos y la prueba de propiedades, como la existencia de una instancia de CS para una capacidad concreta, son actividades distintas. Para los futuros estudios experimentales queda por definir qué datos de entrada, versiones de artefactos, configuración de ejecución y evidencia se conservarán para comparar ejecuciones. [Community Z Tools, comprobación de tipos](https://czt.sourceforge.net/typechecker/)

## 11. Bibliografía inicial

1. Wing, J. M. (1990). *A Specifier's Introduction to Formal Methods*. IEEE Computer, 23(9), 8–22. [Artículo](https://www.cs.columbia.edu/~wing/publications/Wing90a.pdf)
2. Zhong, H. y Zhu, S. (2026). *AI Harness Engineering: A Runtime Substrate for Foundation-Model Software Agents*. arXiv:2605.13357. [Texto](https://arxiv.org/pdf/2605.13357)
3. Barbaste, P., Darrigol, T., Vu, G. y Wiltberger, T. (2026). *Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents — A Source-Code Study of Eleven Systems*. arXiv:2609.00006. [Texto](https://arxiv.org/pdf/2609.00006)
4. Spivey, J. M. (1992). *The Z Notation: A Reference Manual*, 2.ª ed. [Sitio del autor](https://spivey.oriel.ox.ac.uk/mike/zrm/) · [Repositorio del manual](https://github.com/Spivoxity/zrm)
5. ISO/IEC 13568:2002. *Information technology — Z formal specification notation — Syntax, type system and semantics*. [Ficha de ISO](https://www.iso.org/standard/21573.html)
6. OpenAI (2026). *Harness engineering: leveraging Codex in an agent-first world*. [Artículo](https://openai.com/index/harness-engineering/)

Wing fundamenta el tratamiento de sintaxis, semántica y satisfacción. Spivey e ISO fundamentan el uso de Z. Los trabajos de Harness Engineering aportan contexto arquitectónico. La división en fases PR, CS, CT y EE, sus niveles acumulativos y la composición de CS son definiciones del sistema descrito en este documento.
