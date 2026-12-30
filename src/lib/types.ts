export type Rol = 'director' | 'gerente_comercial' | 'vendedor' | 'almacen' | 'entrega' | 'cobranza';

export interface Perfil { id: string; nombre: string; usuario: string | null; rol: Rol | null; activo: boolean; creado_en: string;
  /** Puestos adicionales y todos juntos (script 34). `rol` es el puesto principal. */
  roles_extra?: Rol[]; puestos?: Rol[];
}

export type TipoPersona = 'PF' | 'PM';
export type TipoCliente = 'clinica' | 'persona';
export interface Cliente {
  id: number; nombre: string; tipo_persona: TipoPersona | null; /** null = se guardó sin celular (script 37). */ telefono: string | null; correo: string | null;
  direccion: string; rfc: string | null; direccion_fiscal: string | null; vendedor_id: string | null; activo: boolean; creado_en: string; prospecto?: boolean;
  /** Script 37. Los clientes anteriores no lo traen hasta que se editan. */
  tipo_cliente?: TipoCliente | null; contacto_nombre?: string | null; contacto_puesto?: string | null;
  compras_previas?: number | null; monto_facturado_previo?: number | null;
}

/** Petición para pasar entre clientes y prospectos (script 36). La confirma gerente_comercial o el director. */
export interface CambioTipoCliente {
  id: number; cliente_id: number; a_prospecto: boolean; motivo: string; estado: 'pendiente' | 'aprobado' | 'rechazado' | 'retirado' | 'sin_efecto';
  solicitado_por: string | null; solicitado_en: string; resuelto_por: string | null; resuelto_en: string | null; nota: string | null;
}

export interface Producto {
  codigo: number; nombre: string; precio_lista: number; venta_usd_ref: number | null;
  descuento_distribuidores_pct: number | null; stock: number; stock_minimo: number; activo: boolean; actualizado_en: string;
}

export type EstadoCot = 'en_espera' | 'confirmada' | 'cancelada';
export interface Cotizacion {
  id: number; folio: string; cliente_id: number; vendedor_id: string; fecha: string;
  estado: EstadoCot; con_iva: boolean; subtotal: number; iva: number; total: number;
  /** Envío fuera de la ciudad (script 39); falta si la base aún no tiene el script. */
  paqueteria?: number;
}
export interface CotizacionItem {
  id: number; cotizacion_id: number; producto_codigo: number; descripcion: string; cantidad: number;
  precio_lista: number; precio_aplicado: number; descuento_pct: number; importe: number;
}

export type TipoDocumento = 'ine_frente' | 'ine_reverso' | 'constancia_fiscal' | 'comprobante_domicilio' | 'acta_constitutiva';
export interface DocumentoExpediente { id: number; cliente_id: number; tipo: TipoDocumento; storage_path: string; vigente: boolean; subido_en: string }
export interface EstadoPapeleria { tipo_persona: TipoPersona | null; faltantes: string[]; completa: boolean }

/** Renglón en edición (cotización). */
export interface Renglon { codigo: number; descripcion: string; cantidad: number; precio_lista: number; precio_aplicado: number }

export type EstadoSol = 'pendiente' | 'autorizada' | 'surtida' | 'entregada' | 'consumo_registrado' | 'cerrada' | 'cancelada';
export interface Solicitud {
  id: number; folio: string; tipo: 'factura' | 'remision'; flujo: 'venta_directa' | 'cirugia_programada'; cliente_id: number; vendedor_id: string;
  cotizacion_id: number | null; fecha: string; metodo_pago: string | null; uso_cfdi: string | null; forma_pago: string | null;
  con_credito: boolean; con_anticipo: boolean; anticipo: number; subtotal: number; iva: number; total: number; monto_financiado: number;
  fecha_procedimiento: string | null; notas_procedimiento: string | null; estado: EstadoSol; creado_en: string;
  autorizada_por: string | null; autorizada_en: string | null; cancelada_motivo: string | null; pedido_nota?: string | null; nota_vendedor?: string | null; pago_15_dias?: boolean;
  paqueteria?: number; forma_pago_2?: string | null; monto_forma_2?: number | null; pago_modificado_en?: string | null;
  docs_pedidos_nota?: string | null; docs_pedidos_en?: string | null; docs_pedidos_por?: string | null; docs_listos_en?: string | null; docs_revisados_en?: string | null;
}
export interface SolicitudItem {
  id: number; solicitud_id: number; producto_codigo: number; descripcion: string; cantidad: number; precio_unitario: number;
  precio_origen: 'cotizacion' | 'lista'; precio_lista_ref: number; descuento_heredado_pct: number; importe: number;
  cantidad_surtida: number; cantidad_consumida: number | null; devuelta_buen_estado: number; devuelta_danada: number;
}
export type EstadoCredito = 'en_revision' | 'aceptado' | 'no_aceptado' | 'aceptado_monto_menor';
export interface Credito {
  id: number; solicitud_id: number; cliente_id: number; monto_financiado: number; nivel: 'C' | 'B' | 'A'; plazo_dias: number; estado: EstadoCredito;
  requiere_autorizacion_especial: boolean; saldo_abierto_al_solicitar: number;
  autorizacion_especial_por: string | null; autorizacion_especial_en: string | null; autorizacion_especial_motivo: string | null;
  monto_aprobado: number | null; nivel_aprobado: string | null; plazo_aprobado: number | null;
  decidido_por: string | null; decidido_en: string | null; notas_para_vendedor: string | null; creado_en: string;
  aviso_importante: boolean; vendedor_visto_en: string | null;
  financiado_final: number | null; nivel_final: string | null; plazo_final: number | null; ajuste_forma: string | null; ajuste_en: string | null;
}
export interface HistorialCredito {
  liquidadas: number; a_tiempo: number; tarde: number; dias_promedio: number | null; monto_liquidado: number; abiertas: number;
  saldo_abierto: number; vencidas: number; saldo_vencido: number; recomendacion: 'precaucion' | 'favorable' | 'revisar' | 'sin_historial'; saldo_a_favor: number;
}
export interface KpiCobranza {
  desde: string; hasta: string; cobrado: number; num_pagos: number; saldo_favor_aplicado: number; anticipos: number; cuentas_liquidadas: number; clientes_que_liquidaron: number;
  creditos_nuevos: number; creditos_aceptados: number; creditos_no_aceptados: number; cartera_abierta: number; cuentas_abiertas: number;
  saldo_vencido: number; por_vencer: number; vencidas: number; extremas: number; en_revision: number;
}
export interface DocumentoVenta {
  id: number; tipo: 'factura' | 'remision'; es_a8: boolean; folio: string; solicitud_id: number; cliente_id: number; vendedor_id: string | null;
  fecha: string; subtotal: number; iva: number; total: number; contpaqi_folio: string | null; contpaqi_uuid: string | null; cancelado: boolean;
}
export interface Envio {
  id: number; solicitud_id: number; estado: 'en_transito' | 'entregado'; enviado_en: string; enviado_por: string | null; entregado_en: string | null;
  entregado_por: string | null; foto_path: string | null;
}
