# Diagrama de Casos de Uso - Módulo SIRE

**Autor:** Diego Alonso Toledo Chiclayo  
**Fecha:** 09 de diciembre de 2026

```mermaid
flowchart LR
    %% Actores reales
    %% ADMIN/ADMINISTRADOR: SIRE_CONFIG_ROLES + SIRE_OPERATION_ROLES
    %% CONTADOR: SIRE_OPERATION_ROLES
    %% FACTURADOR/OPERADOR_FACTURACION: SIRE_OPERATION_ROLES
    Admin((Administrador<br/>ADMIN / ADMINISTRADOR))
    Contador((Contador<br/>CONTADOR))
    Facturador((Facturador<br/>FACTURADOR / OPERADOR_FACTURACION))
    SUNAT((SUNAT<br/>servicio externo))

    subgraph SIRE["SYNC-SUNAT — Módulo SIRE (RVIE/RCE)"]
        direction TB
        UC1(["Configurar credenciales SIRE<br/>/sire/configuracion<br/>/sire/configuracion/status"])
        UC2(["Mapear cuentas PCGE<br/>/sire/mapeo-contable"])
        UC3(["Consultar periodos RVIE/RCE<br/>/sire/periodos"])
        UC4(["Importar propuesta TXT<br/>/sire/importar"])
        UC5(["Conciliar registros<br/>/sire/conciliacion"])
        UC6(["Generar resumen<br/>/sire/resumen"])
        UC7(["Ver historial<br/>/sire/historial"])
        UC8(["Reportar libro a SUNAT<br/>/sire/reportar"])
        UC9(["Cerrar periodo<br/>/sire/cierre"])
        UC10(["Consultar estado de proceso<br/>/sire/periodos/status<br/>/sire/importar/estado<br/>/sire/reportar/estado"])
        UC11(["Gestionar propuesta preliminar<br/>/sire/proposal, /sire/preliminar<br/>/sire/export"])
        UC12(["Previsualizar asientos contables<br/>/sire/asientos-preview"])
        UC13(["Seleccionar empresa Multi-RUC<br/>/empresa/listar"])
        UC14(["Configurar datos de empresa<br/>/sire/configuracion<br/>/empresa/configuracion"])
        UC15(["Validar RUC de empresa<br/>/empresa/validar-ruc/:ruc"])
    end

    %% Administrador: configuración y operación completa
    Admin --> UC1
    Admin --> UC2
    Admin --> UC3
    Admin --> UC4
    Admin --> UC5
    Admin --> UC6
    Admin --> UC7
    Admin --> UC8
    Admin --> UC9
    Admin --> UC10
    Admin --> UC11
    Admin --> UC12
    Admin --> UC13
    Admin --> UC14
    Admin --> UC15

    %% Contador: operación SIRE; no configura credenciales ni mapeo
    Contador --> UC3
    Contador --> UC4
    Contador --> UC5
    Contador --> UC6
    Contador --> UC7
    Contador --> UC8
    Contador --> UC9
    Contador --> UC10
    Contador --> UC11
    Contador --> UC12
    Contador --> UC14
    Contador --> UC15

    %% Facturador: mismos permisos operativos del backend
    Facturador --> UC3
    Facturador --> UC4
    Facturador --> UC5
    Facturador --> UC6
    Facturador --> UC7
    Facturador --> UC8
    Facturador --> UC9
    Facturador --> UC10
    Facturador --> UC11
    Facturador --> UC12
    Facturador --> UC14
    Facturador --> UC15

    %% Dependencias UML
    UC3 -.->|"<<include>>"| UC10
    UC4 -.->|"<<include>>"| UC10
    UC8 -.->|"<<include>>"| UC10
    UC11 -.->|"<<include>>"| UC10

    %% Integración externa con SUNAT
    SUNAT --- UC3
    SUNAT --- UC8

    %% Rutas frontend verificadas en src/routes/appRoutes.tsx:
    %% /sire/credenciales y /sire/mapeo-contable: roles ADMIN
    %% /sire/importar, /sire/periodos y /sire/historial: ADMIN, CONTADOR, FACTURADOR
    %% /sire/conciliacion y /sire/cierre: protegidas por sesión; backend limita a SIRE_OPERATION_ROLES
    %% El backend no incluye AUDITOR dentro de SIRE_OPERATION_ROLES.

    classDef actor fill:#f9f,stroke:#333,stroke-width:2px;
    classDef external fill:#fff2cc,stroke:#333,stroke-width:2px;
    classDef usecase fill:#eef2ff,stroke:#334155,stroke-width:1.5px;
    class Admin,Contador,Facturador actor;
    class SUNAT external;
    class UC1,UC2,UC3,UC4,UC5,UC6,UC7,UC8,UC9,UC10,UC11,UC12,UC13,UC14,UC15 usecase;
```
