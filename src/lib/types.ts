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
