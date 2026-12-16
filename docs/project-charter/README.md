# Project Charter

> **UNIVERSIDAD PRIVADA ANTENOR ORREGO**
> **TALLER DE PROYECTO INTEGRADOR SI/TI**
>
> **VERSIÓN 1.2**

## Preparado por

- **Project Manager:** Saldaña Ylquimiche Oliver Alexis

## Historial de Revisiones

| Versión | Fecha | Autor | Descripción |
| --- | --- | --- | --- |
| 1.1 | 26/09/2026 | Ahumada Soles Carlos | Ajuste de la primera versión del Project Charter previo a la presentación en semana 4 |
| 1.2 | 30/10/2026 | Saldaña Ylquimiche Oliver | Ajuste del project charter basado en las retroalimentaciones hasta la semana 9 |

## RESUMEN EJECUTIVO

El proyecto **Sistema de gestión financiera para MYPES con integración a SUNAT** aborda las problemáticas operativas que enfrentan las micro y pequeñas empresas ante la inestabilidad de los servicios tributarios y la fragmentación de su información contable. Consiste en el desarrollo de una arquitectura de integración ligera y resiliente que desacopla la operación comercial interna de la disponibilidad de los servicios externos de SUNAT.

A través del procesamiento asíncrono gestionado con colas, el sistema permite la ingesta, validación y transmisión confiable de comprobantes de pago (ventas, compras e importaciones). Asimismo, incorpora un motor de ingesta y normalización de estructuras heterogéneas capaz de descomponer archivos planos TXT del Programa de Libros Electrónicos (PLE), archivos XML y propuestas del SIRE, contrastando automáticamente la información para detectar discrepancias y omisiones sin sobrecargar los recursos locales de la PYME.

## MARCO TEÓRICO

El proyecto se sustenta en tres pilares fundamentales: la normativa tributaria vigente, los principios de consistencia contable y los patrones de resiliencia en desarrollo de software.

A nivel tributario, las empresas en el Perú deben cumplir con las estructuras formales establecidas por la SUNAT. Esto incluye la generación de archivos de texto plano (TXT) para el Programa de Libros Electrónicos (PLE) en registros esenciales como Libro Diario, Mayor, Compras y Ventas, el uso de comprobantes electrónicos en formato XML y la interacción con el Sistema Integrado de Registros Electrónicos (SIRE), el cual emite propuestas de compras y ventas que deben contrastarse con los registros internos del contribuyente.

En el aspecto contable, la solución aplica de forma automatizada el principio clásico de la partida doble. Esto significa que el sistema verifica la igualdad obligatoria entre las sumas del «Debe» y del «Haber» antes de ejecutar cualquier cruce de datos o envío formal, asegurando que la información de origen sea matemáticamente coherente y no genere inconsistencias posteriores ante la entidad tributaria.

En el ámbito técnico, el sistema implementa una arquitectura resiliente basada en comunicación asíncrona y procesamiento desacoplado. Este enfoque permite que las ventas y operaciones de la empresa continúen funcionando con normalidad incluso ante interrupciones de internet o caídas de los servicios de SUNAT. Para lograrlo, los comprobantes y transacciones se guardan temporalmente en colas de espera seguras en la base de datos local y se procesan mediante reintentos automáticos progresivos en cuanto la conexión externa se restablece.

Finalmente, la evaluación del comportamiento del sistema se fundamenta en métricas de confiabilidad operativa, principalmente el tiempo medio de detección de caídas (MTTD) y el tiempo medio de recuperación del servicio (MTTR), garantizando una solución ligera, rápida y tolerante a fallos para la infraestructura de una MYPE.

## POSICIONAMIENTO

**1. Declaración de Posicionamiento (Fórmula estándar de producto)**

- **Para:** Pequeñas y medianas empresas (MYPES) que emiten facturas electrónicas y deben cumplir con sus obligaciones tributarias.
- **Que presentan el problema de:** Sufrir demoras, inconsistencias o bloqueos en sus operaciones diarias debido a caídas frecuentes en los servicios de SUNAT y la dificultad de cruzar manualmente datos dispersos (archivos TXT del PLE, XML y propuestas del SIRE).
- **El producto:** Sistema de gestión financiera con integración a SUNAT.
- **Es una solución de:** Integración y conciliación contable-tributaria ligera y tolerante a fallos.
- **Que permite:** Continuar con la venta y registro comercial sin interrupciones, asegurando el envío en segundo plano hacia SUNAT y contrastando automáticamente las compras y ventas locales contra el SIRE.
- **A diferencia de:** Los sistemas contables tradicionales o ERPs complejos que se congelan cuando no hay conexión externa o requieren que el usuario revise y cruce los libros a mano.
- **Nuestro valor principal es:** Una solución liviana que consume pocos recursos en la computadora de la empresa, no pierde transacciones ante fallas de red y reduce al mínimo el trabajo manual de revisión contable.

**2. Beneficios de Posicionamiento en el Mercado**

- **Continuidad del negocio:** Las ventas de la empresa no se detienen aunque los servidores de SUNAT no estén disponibles.
- **Cero pérdida de información:** Todo comprobante queda almacenado y encolado en menos de 3 segundos para su procesamiento posterior.
- **Ahorro de tiempo administrativo:** Detección automática de discrepancias y omisiones entre lo registrado por la empresa y lo propuesto por SUNAT.

### PLANTEAMIENTO DEL PROBLEMA

| Problema | Causas | Consecuencias |
| --- | --- | --- |
| Inconsistencias y demoras en el envío de comprobantes por caídas o fallos de SUNAT | • Conexión directa y dependiente del servicio web de SUNAT (si SUNAT falla, el sistema se detiene). • Cortes de internet o saturación frecuente de los servidores de SUNAT. • Falta de un mecanismo local que guarde y encole las transacciones pendientes | Esto provoca la paralización inmediata de las ventas y de la emisión de comprobantes en la empresa. Como resultado, se generan descuadres entre las ventas registradas internamente y las que realmente figuran en SUNAT, perdiendo el control y la trazabilidad sobre qué documentos se enviaron correctamente y cuáles quedaron pendientes. |
| Pérdida de tiempo y errores al procesar y comparar información en diferentes formatos | • Información dispersa en distintos tipos de archivos: texto del PLE (.TXT), facturas electrónicas (.XML) y propuestas del SIRE. • Cruce y revisión manual de las ventas y compras frente a la propuesta del SIRE. • Verificación manual para comprobar que el Debe y el Haber cuadren en los libros contables. | El personal contable y administrativo debe gastar demasiadas horas cuadrando y ordenando archivos de forma manual. Este trabajo repetitivo incrementa la aparición de errores humanos y omisiones en las declaraciones mensuales, lo cual expone al negocio a inconsistencias tributarias y posibles multas de SUNAT. |
| Sistemas existentes poco accesibles o muy pesados para una micro o pequeña empresa | • Los sistemas contables y ERP comerciales son caros y exigen computadoras de alta gama. • Pocas soluciones se enfocan solo en resolver la integración ligera y la tolerancia a fallos | Las MYPES se ven obligadas a seguir gestionando su información en hojas de cálculo o procesos manuales. Además, si intentan procesar volúmenes regulares de datos en equipos informáticos sencillos, la memoria y el procesador se saturan, volviendo la operación extremadamente lenta |

### OBJETIVOS

#### OBJETIVO GENERAL

> 💡 El objetivo de este proyecto es desarrollar una solución de software ligera basada en una arquitectura asíncrona y tolerante a fallos que permita recibir, validar y enviar comprobantes a SUNAT y contrastar registros con el SIRE para poder asegurar la continuidad del negocio y evitar inconsistencias tributarias de las micro y pequeñas empresas (MYPES)

#### OBJETIVOS ESPECÍFICOS

1. **Analizar** los requisitos de las estructuras tributarias de SUNAT (archivos TXT del PLE, XML y SIRE) y las necesidades de integración de las MYPES.
2. **Diseñar** una arquitectura de integración ligera y asíncrona mediante diagramas de componentes para desacoplar el sistema local de los servicios de SUNAT.
3. **Implementar** el módulo de comunicación asíncrona y resiliencia con colas de espera y reintentos automáticos para evitar la pérdida de transacciones si se cae el servicio externo.
4. **Desarrollar** el módulo de ingesta y conciliación automática para procesar archivos planos TXT del PLE y XML, validando el cuadre contable (Debe = Haber) y detectando diferencias frente al SIRE.
5. **Construir** una interfaz visual simple y accesible para monitorear el estado de los envíos a SUNAT y revisar las inconsistencias detectadas.
6. **Desplegar** la solución utilizando servicios en la nube manteniendo un bajo consumo de recursos y costos mínimos.
7. **Evaluar** la confiabilidad y el rendimiento del sistema mediante pruebas de estrés y simulación de fallos de red, midiendo tiempos de respuesta, tasa de recuperación y pérdida de operaciones.

### INDICADORES DE ÉXITO

| Nro | Indicador de Éxito | Objetivo Específico |
| --- | --- | --- |
| 1 | Aprobación del Project Charter | OE1 |
| 2 | Aprobación del diseño de arquitectura de integración ligera y asíncrona con sus diagramas de componentes. | OE2 |
| 3 | Módulo asíncrono operativo con tiempo de encolamiento ≤3s y pérdida de operaciones ≤1% ante cortes de conexión | OE3 |
| 4 | Módulo de ingesta procesando archivos TXT del PLE con validación exitosa de la igualdad Debe = Haber y detección de discrepancias con el SIRE. | OE4 |
| 5 | Interfaz web funcional y validada para visualizar en tiempo real el estado de los envíos y las inconsistencias detectadas | OE5 |
| 6 | Despliegue funcional en la nube dentro del presupuesto planificado | OE6 |
| 7 | Informe de pruebas de resiliencia aprobado, demostrando una tasa de recuperación ≥ 95 % y latencia P95 ≤ 1000 ms | OE7 |

### ALCANCE DEL PROYECTO

- **Criterios de inclusión**
  - Módulo de lectura y procesamiento de archivos planos TXT del PLE.
  - Validación automática del cuadre contable (igualdad exacta entre las sumas del Debe y el Haber).
  - Módulo de conciliación automática entre comprobantes internos (XML/TXT) y las propuestas de compras y ventas del SIRE de SUNAT.
  - Mecanismo de procesamiento asíncrono con colas de contingencia y reintentos automáticos ante caídas o lentitud de SUNAT.
  - Panel web para revisar el estado de envío de los comprobantes y consultar discrepancias u omisiones detectadas.
  - Entrega de documentación técnica completa (requisitos, arquitectura de software y resultados de pruebas de resiliencia).
- **Criterios de exclusión**
  - No incluye el desarrollo de un sistema ERP integral ni módulos de planillas, inventarios o ventas en tienda física.
  - No incluye modificaciones ni mantenimiento de los servidores o servicios internos de SUNAT.
  - No contempla trámites ni procesos contables ajenos a la facturación electrónica, PLE y SIRE.
  - No se considera la gestión ni emisión de comprobantes impresos o fuera de los estándares de SUNAT.

### RESTRICCIONES

- **Tiempo:** El desarrollo y la entrega del sistema se limitan estrictamente al calendario académico de septiembre a diciembre de 2026.
- **Presupuesto:** El proyecto opera con herramientas de capa gratuita y un gasto máximo de S/ 161 destinado a la infraestructura en la nube (Supabase, Render y Vercel).
- **Normativa externa:** La solución está condicionada por las especificaciones técnicas y formatos oficiales vigentes de SUNAT para PLE y SIRE.
- **Entorno de pruebas:** Las mediciones de fallos y caídas se restringen a escenarios controlados con datos de prueba reproducibles.
- **Infraestructura ligera:** El sistema debe funcionar sin sobrecargar memoria ni procesador, adaptándose a las computadoras básicas de una MYPE.

### IMPACTO EN LA ORGANIZACIÓN

La implementación de este sistema permite que la empresa mantenga sus operaciones comerciales sin detenerse cuando SUNAT o el internet fallen, guardando los comprobantes en cola para enviarlos de forma automática en cuanto se recupere la conexión.

Asimismo, reduce considerablemente el trabajo manual del área contable al automatizar la lectura de archivos planos y el cruce contra las propuestas del SIRE, tarea que antes tomaba horas de revisión en hojas de cálculo. Esto evita errores humanos, previene descuadres en los libros y reduce el riesgo de multas tributarias, entregando una solución moderna y económica que no exige computadoras costosas.

### ORGANIZACIÓN DEL PROYECTO

El proyecto se gestiona mediante el marco de trabajo ágil Scrum, organizado en sprints para cumplir con las fases de planificación, desarrollo del core resiliente, ingesta de datos y pruebas de estrés. La coordinación se apoya en GitHub para el control de versiones y reuniones periódicas con el patrocinador para validar los entregables técnicos.

### EQUIPO DEL PROYECTO

| Rol | Miembro | Responsabilidades |
| --- | --- | --- |
| Project Manager | Saldaña Ylquimiche Oliver Alexis | Coordina el cronograma general, controla el cumplimiento del alcance, gestiona los riesgos y supervisa las entregas del equipo. |
| Scrum Master | Toledo Chiclayo Diego Alonso | Facilita las ceremonias ágiles, remueve bloqueos técnicos del equipo y vela por el cumplimiento del backlog en cada sprint. |
| Arquitecto de Software | Ahumada Soles Carlos Jorge | Diseña la arquitectura ligera de integración, define la lógica asíncrona de resiliencia y modela la estructura de base de datos. |
| Desarrollador Backend | Salirrosas Vasquez Jhordy Adrian | Desarrolla la ingesta y lectura de archivos TXT/XML, la lógica de colas y la integración de servicios. |
| Desarrollador Frontend | Velasquez Miranda Michael Jhordan | Construye la interfaz web de usuario, el panel de monitoreo de comprobantes y la visualización de discrepancias contables. |

### STAKEHOLDERS

| Stakeholders | Necesidades | Entregables |
| --- | --- | --- |
| Walter Manuel Cueva Chavez | Supervisar el desarrollo técnico, verificar el cumplimiento de las metas del proyecto y validar la arquitectura de integración. | • Project Charter y documentos correspondientes al proyecto • Diseño de arquitectura de la solución. • Plan y resultados de pruebas de resiliencia. • Informe final de evaluación de resultados. |

### RECURSOS REQUERIDOS

Los recursos que se necesitarán a lo largo de este proyecto son los mencionados a continuación:

| Naturaleza del gasto | Descripción | Cantidad | Precio Unitario | Precio Total |
| --- | --- | --- | --- | --- |
| Base de Datos | Suscripción a Supabase (PostgreSQL para almacenamiento y colas de contingencia) | 1 | S/ 68.00 | S/ 68.00 |
| Herramientas de Desarrollo | Visual Studio Code (Entorno de desarrollo para programación) | 5 | S/ 0.00 | S/ 0.00 |
| Servidor Backend | Render (Servicio Starter 24/7 sin suspensión para backend y worker de colas) | 1 | S/ 25.00 | S/ 25.00 |
| Despliegue Frontend | Vercel (Plan Pro para alta disponibilidad y baja latencia de la web) | 1 | S/ 68.00 | S/ 68.00 |
| Seguridad y Red | Cloudflare (Gestión de DNS, seguridad y enrutamiento) | 1 | S/ 0.00 | S/ 0.00 |
| Control de Versiones | GitHub (Gestión de repositorios y trabajo colaborativo) | 5 | S/ 0.00 | S/ 0.00 |
| Información Técnica | Documentación técnica y estructuras oficiales PLE/SIRE (SUNAT) | 1 | S/ 0.00 | S/ 0.00 |
|  |  |  | **TOTAL** | **S/ 161.00** |

#### BIENES

| Naturaleza del gasto | Tipo | Descripción | Unidad de Medida | Cantidad | Precio Unitario |
| --- | --- | --- | --- | --- | --- |
| Herramienta de desarrollo | Software libre | Visual Studio Code: Editor de código para el desarrollo del sistema | Licencia de usuario | 5 | S/ 0.00 |
| Base de datos y almacenamiento | Plataforma en la nube | Supabase: Base de datos PostgreSQL para almacenamiento y gestión de colas de procesamiento. | Suscripción mensual | 1 | S/ 68.00 |
| Seguridad y conectividad | Servicio en la nube | Cloudflare: Gestión de dominios (DNS), rutas y protección de tráfico | Cuenta / Plan | 1 | S/ 0.00 |

#### SERVICIOS

| Naturaleza del gasto | Descripción | Unidad de Medida | Precio Unitario | Precio Total |
| --- | --- | --- | --- | --- |
| Control de versiones | GitHub: Plataforma para alojamiento del repositorio de código y trabajo colaborativo del equipo. | Cuenta de usuario | S/ 0.00 | S/ 0.00 |
| Hosting y despliegue Backend | Render: Servicio de nube para ejecutar las APIs y los procesos en segundo plano. | Servicio mensual | S/ 25.00 | S/ 25.00 |
| Hosting y despliegue Frontend | Vercel: Servicio en la nube para publicar la aplicación web visible para el usuario. | Servicio mensual | S/ 68.00 | S/ 68.00 |

### FASES E HITOS DEL PROYECTO

| Fase del proyecto | Hito del proyecto | Fecha Estimada | Entregables incluidos | Prioridad |
| --- | --- | --- | --- | --- |
| Inicio | Aprobación del Acta de Constitución (Project Charter) | 09/09/2026 – 12/09/2026 | Project Charter y Definición del alcance inicial | Alta |
| Planificación | Plan de trabajo y requerimientos definidos | 14/09/2026 – 25/09/2026 | Documento de requisitos del sistema y Backlog del proyecto | Alta |
| Desarrollo (Sprint 1) | Core resiliente y arquitectura de integración | 26/09/2026 – 03/10/2026 | Diseño de arquitectura, Módulo de integración y Módulo de procesamiento resiliente | Alta |
| Revisión intermedia | Demostración del prototipo Backend | 04/10/2026 – 10/10/2026 | Prototipo funcional probado y reajuste de tareas | Media |
| Desarrollo (Sprint 2) | Ingesta de datos heterogéneos | 11/10/2026 – 07/11/2026 | Módulo de ingesta de archivos TXT (PLE), XML y propuesta SIRE | Alta |
| Mejora e Integración | Integración total de módulos | 08/11/2026 – 21/11/2026 | Módulo de conciliación automatizada y Plan de pruebas de resiliencia aprobado | Alta |
| Control y Pruebas | Pruebas de resiliencia y estrés | 22/11/2026 – 12/12/2026 | Simulación de caídas de red, medición de tiempos de respuesta (MTTD/MTTR) e Informe de resultados | Alta |
| Cierre | Cierre formal del proyecto | 13/12/2026 – 19/12/2026 | Informe final de evaluación de resultados y cierre del proyecto | Media |

### ENFOQUES DE TRABAJO

- **Metodología de trabajo:** Se utilizará un marco ágil basado en Scrum, organizando el desarrollo en ciclos cortos (Sprints) con revisiones continuas del avance y entregas funcionales en cada etapa.
- **Organización del equipo:** Los roles están divididos de acuerdo a las fortalezas de cada integrante: Project Manager (gestión y control), Scrum Master (seguimiento ágil), Arquitecto de Software (diseño de la solución técnica), y Desarrolladores Frontend y Backend (construcción de pantallas y lógica de negocio).
- **Estrategia técnica:** El desarrollo se enfoca en una arquitectura desacoplada. Esto significa que las ventas y operaciones de la empresa no dependerán de si la página de SUNAT responde de inmediato; los datos se guardan en colas de espera para procesarse y reintentarse automáticamente de forma segura.
- **Control de versiones y despliegue:** Se empleará GitHub para el control del código fuente, asegurando revisiones cruzadas y despliegues continuos hacia Vercel (interfaz) y Render (servicios).

### RIESGOS Y MITIGACIÓN

| N° | Riesgo | Probabilidad | Impacto | Tipo de Estrategia | Estrategia |
| --- | --- | --- | --- | --- | --- |
| 1 | Caídas temporales o respuestas lentas en los servicios de SUNAT. | Alta | Alto | Mitigar | Implementar colas de mensajes y un mecanismo de reintentos automáticos (máximo 3 reintentos) para no interrumpir el trabajo de la empresa. |
| 2 | Errores por diferencias de formato en los archivos ingresados (TXT del PLE, XML o SIRE) | Media | Alto | Mitigar | Crear validadores y lectores automáticos que revisen la estructura de los archivos y verifiquen la igualdad entre el Debe y el Haber antes de procesarlos. |
| 3 | Pérdida de comprobantes o transacciones al fallar la conexión a internet | Media | Alto | Evitar | Guardar cada operación pendiente en la base de datos local en menos de 3 segundos antes de intentar enviarla al exterior. |
| 4 | Dificultad para cruzar automáticamente las compras/ventas internas con las propuestas del SIRE | Media | Medio | Mitigar | Estandarizar identificadores clave (número de RUC, serie, número de comprobante y montos) para facilitar la conciliación y mostrar discrepancias en un panel visual. |
| 5 | Falta de datos reales suficientes de empresas para ejecutar pruebas realistas. | Media | Medio | Aceptar / Mitigar | Generar paquetes de datos de prueba simulados con errores conocidos para probar la detección y recuperación del sistema. |

### GLOSARIO

- **Arquitectura desacoplada:** Estilo de diseño donde las partes del sistema no dependen directamente unas de otras, permitiendo que la aplicación siga funcionando internamente aunque un servicio externo falle o no responda.
- **Cola de espera (Queue):** Espacio donde el sistema guarda de forma segura las operaciones pendientes de envío para procesarlas una a una en cuanto haya conexión disponible.
- **Conciliación automatizada:** Proceso en el cual el sistema compara por su cuenta los registros de ventas y compras de la empresa contra las propuestas de SUNAT para detectar coincidencias, diferencias o faltantes.
- **Ingesta de datos:** Mecanismo encargado de leer, interpretar y cargar dentro del sistema la información que viene de distintos tipos de documentos (como archivos TXT o XML).
- **Partida doble:** Regla contable fundamental que exige que la suma total registrada en el «Debe» sea idéntica a la suma del «Haber».
- **Procesamiento asíncrono:** Forma de trabajo en la que una tarea se envía a ejecutar en segundo plano sin congelar la pantalla del usuario ni obligarlo a esperar.
- **Reintento automático:** Acción del sistema de intentar reenviar una operación fallida varias veces de manera controlada antes de marcarla como un error definitivo.
- **Resiliencia de software:** Capacidad que tiene el sistema para soportar fallas externas (como cortes de internet o caídas de SUNAT) y recuperarse sin perder información ni interrumpir el negocio.
- **Trazabilidad:** Capacidad de consultar y seguir en cualquier momento el historial y estado de un comprobante (si está pendiente, enviado o rechazado).

### SIGLARIO

- **DNS:** *Domain Name System* (Sistema de Nombres de Dominio, encargado de traducir direcciones web a direcciones IP).
- **MTBF:** *Mean Time Between Failures* (Tiempo Medio Entre Fallas: promedio de tiempo que el sistema funciona sin problemas).
- **MTTD:** *Mean Time To Detect* (Tiempo Medio de Detección: tiempo que tarda el sistema en darse cuenta de que hubo una caída o error).
- **MTTR:** *Mean Time To Recovery* (Tiempo Medio de Recuperación: tiempo que tarda el sistema en volver a la normalidad tras una falla).
- **MYPE / PyME:** Micro y Pequeña Empresa / Pequeña y Mediana Empresa.
- **PLE:** Programa de Libros Electrónicos (sistema de SUNAT basado en archivos de texto plano TXT).
- **SIRE:** Sistema Integrado de Registros Electrónicos (plataforma web de SUNAT para la gestión de compras y ventas).
- **SUNAT:** Superintendencia Nacional de Aduanas y de Administración Tributaria (entidad tributaria de Perú).
- **TXT:** Formato de archivo de texto plano sin formato especial.
- **XML:** *Extensible Markup Language* (Lenguaje de Marcado Extensible: formato estándar para comprobantes de pago electrónicos).

### BIBLIOGRAFÍA

- International Organization for Standardization. (2023). *Systems and software engineering — Systems and software Quality Requirements and Evaluation (SQuaRE) — Product quality model* (Norma ISO/IEC 25010:2023). https://www.iso.org/standard/78176.html
- Nygard, M. T. (2018). *Release It!: Design and Deploy Production-Ready Software* (2.ª ed.). Pragmatic Bookshelf. https://pragprog.com/titles/mnee2/release-it-second-edition/
- Brown, A., & Wilson, G. (Eds.). (2012). *The architecture of open source applications: Structure, scale, and a few more ways to build software* (Vol. 2). AOSA Project. https://aosabook.org/en/index.html
- Microsoft Corporation. (2024). *Patrón Queue-Based Load Leveling (Nivelación de carga basada en colas)*. Centro de Arquitectura de Azure. https://learn.microsoft.com/es-es/azure/architecture/patterns/queue-based-load-leveling
- Montesi, F., & Weber, J. (2016). *Circuit breakers, discovery, and API gateways in microservices*. arXiv. https://arxiv.org/abs/1609.05830

### APROBACIÓN

| Nombre | Cargo | Firma | Fecha |
| --- | --- | --- | --- |
| Walter Cueva Chavez | Portfolio Manager |  |  |
