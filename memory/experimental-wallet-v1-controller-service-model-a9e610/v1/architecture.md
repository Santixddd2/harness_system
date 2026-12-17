# Arquitectura de la billetera experimental

El proceso Node.js expone una API HTTP/JSON y crea un estado nuevo en memoria al arrancar. Cada solicitud pasa por el controlador, que autentica la credencial y valida el rol, el alcance y la estructura antes de llamar al servicio monetario. El servicio aplica las reglas de negocio y usa el modelo para consultar o publicar el estado. El modelo representa las cuentas, los saldos y el historial. Sus dependencias no incluyen al controlador ni al servicio.

## Módulos y dependencias

| Módulo | Capas | Responsabilidad | Dependencias CS |
| --- | --- | --- | --- |
| `access` | Controlador, servicio | Resolver la credencial en un agente y proporcionar la política de identidad y alcance. | Arquitectura |
| `ledger` | Controlador, servicio, modelo | Atender movimientos, compensaciones y consultas del saldo y el historial. | Arquitectura, acceso |

El esquema axiomático de arquitectura fija las composiciones de capa y admite únicamente llamadas de controlador a servicio y de servicio a modelo. El grafo declara por separado las dependencias entre artefactos. La política rechaza ciclos y cualquier arista ajena a la lista permitida. Los tipos de resultado, la codificación de los identificadores y las definiciones de identidad son piezas transversales sin estado mutable. El controlador determina el alcance de una transacción a partir de su identificador y el servicio consulta el identificador completo en el historial.

La consistencia de R-012 y R-016 requiere un punto de publicación para las dos cuentas, el registro nuevo y la eventual marca del original. La implementación publica un único estado en una sección síncrona después de completar la lectura del cuerpo HTTP. Las consultas también toman su resultado en una sección síncrona. Esta estrategia es aplicable a un único proceso que posee todo el estado. Una arquitectura con varios procesos o con almacenamiento persistente necesitaría un mecanismo de coordinación distinto.

Los detalles de cinco participantes y sus balances iniciales pertenecen al experimento. La separación de capas, la dirección de dependencias y la publicación atómica son reutilizables. El modelo Z usa tipos finitos, funciones, relaciones y aritmética entera del toolkit de Z.
