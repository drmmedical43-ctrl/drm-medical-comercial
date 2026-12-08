export type Rol = 'director' | 'gerente_comercial' | 'vendedor' | 'almacen' | 'entrega' | 'cobranza';

export interface Perfil { id: string; nombre: string; usuario: string | null; rol: Rol | null; activo: boolean; creado_en: string }

export type TipoPersona = 'PF' | 'PM';
export interface Cliente {
  id: number; nombre: string; tipo_persona: TipoPersona | null; telefono: string; correo: string | null;
  direccion: string; rfc: string | null; direccion_fiscal: string | null; vendedor_id: string | null; activo: boolean; creado_en: string;
}

export interface Producto {
  codigo: number; nombre: string; precio_lista: number; venta_usd_ref: number | null;
  descuento_distribuidores_pct: number | null; stock: number; stock_minimo: number; activo: boolean; actualizado_en: string;
}

export type EstadoCot = 'en_espera' | 'confirmada' | 'cancelada';
export interface Cotizacion {
  id: number; folio: string; cliente_id: number; vendedor_id: string; fecha: string;
  estado: EstadoCot; con_iva: boolean; subtotal: number; iva: number; total: number;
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
  autorizada_en: string | null; cancelada_motivo: string | null;
}
export interface SolicitudItem {
  id: number; solicitud_id: number; producto_codigo: number; descripcion: string; cantidad: number; precio_unitario: number;
  precio_origen: 'cotizacion' | 'lista'; precio_lista_ref: number; descuento_heredado_pct: number; importe: number;
  cantidad_surtida: number; cantidad_consumida: number | null; devuelta_buen_estado: number; devuelta_danada: number;
}
export interface Credito {
  id: number; solicitud_id: number; monto_financiado: number; nivel: 'C' | 'B' | 'A'; plazo_dias: number; estado: string;
  requiere_autorizacion_especial: boolean; monto_aprobado: number | null; plazo_aprobado: number | null; notas_para_vendedor: string | null;
}
export interface DocumentoVenta {
  id: number; tipo: 'factura' | 'remision'; es_a8: boolean; folio: string; solicitud_id: number; cliente_id: number; vendedor_id: string | null;
  fecha: string; subtotal: number; iva: number; total: number; contpaqi_folio: string | null; contpaqi_uuid: string | null; cancelado: boolean;
}
export interface Envio {
  id: number; solicitud_id: number; estado: 'en_transito' | 'entregado'; enviado_en: string; entregado_en: string | null;
  entregado_por: string | null; foto_path: string | null;
}
