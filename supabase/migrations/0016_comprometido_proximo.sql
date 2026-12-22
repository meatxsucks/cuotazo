create view finanzas.estimacion_tarjeta with (security_invoker = true) as
with base as (
  select
    d.usuario_id,
    d.banco,
    d.nombre,
    d.fecha_facturacion,
    d.proximo_vencimiento,
    d.monto_facturado,
    d.pago_minimo,
    coalesce(s.contado, 0) as contado_sin_facturar,
    coalesce(s.declaradas, 0) as declaradas,
    greatest(coalesce(d.monto_pagado, 0), coalesce(pg.monto, 0)) as pagado,
    coalesce(q.monto, 0) as cuotas_mes,
    q.mes as mes_cuotas,
    greatest(coalesce(q.monto, 0) - coalesce(k.monto, 0), 0) as sin_explicar
  from finanzas.deuda_producto d
  left join lateral (
    select
      sum(-m.monto) filter (where coalesce(m.cuotas_total, 1) <= 1) as contado,
      sum(-m.monto) filter (where m.cuotas_declaradas > 1) as declaradas
    from finanzas.movimiento_categorizado m
    where m.usuario_id = d.usuario_id and m.banco = d.banco and m.producto_nombre = d.nombre
      and m.producto_tipo = 'tarjeta' and m.monto < 0
      and m.fecha > d.fecha_facturacion
  ) s on true
  left join lateral (
    select sum(m.monto) as monto
    from finanzas.movimiento m
    where m.usuario_id = d.usuario_id and m.banco = d.banco and m.producto_nombre = d.nombre
      and m.producto_tipo = 'tarjeta' and m.categoria = 'pago_tarjeta_credito' and m.monto > 0
      and m.fecha > d.fecha_facturacion
  ) pg on true
  left join finanzas.deuda_cuota_mes q
    on q.usuario_id = d.usuario_id and q.banco = d.banco and q.tipo = 'tarjeta' and q.nombre = d.nombre
   and q.mes = date_trunc('month', d.proximo_vencimiento + interval '1 month')::date
  left join lateral (
    select sum(c.cuota) as monto
    from (
      select distinct on (m.fecha, abs(m.monto_total_compra), m.cuotas_total)
        abs(m.monto) as cuota, m.cuota_actual, m.cuotas_total
      from finanzas.movimiento m
      where m.usuario_id = d.usuario_id and m.banco = d.banco and m.producto_nombre = d.nombre
        and m.producto_tipo = 'tarjeta' and m.monto < 0 and m.cuotas_total > 1
      order by m.fecha, abs(m.monto_total_compra), m.cuotas_total, m.cuota_actual desc
    ) c
    where c.cuota_actual < c.cuotas_total
  ) k on true
  where d.tipo = 'tarjeta' and d.proximo_vencimiento is not null and coalesce(d.monto_facturado, 0) > 0
),
saldos as (
  select
    b.*,
    case when b.sin_explicar >= 1000 then greatest(b.declaradas - b.sin_explicar, 0) else b.declaradas end as cuotas_declaradas,
    case when b.proximo_vencimiento <= finanzas.hoy_chile() then greatest(b.monto_facturado - b.pagado, 0) else 0 end as saldo_vencido
  from base b
)
select
  s.usuario_id,
  s.banco,
  s.nombre,
  s.fecha_facturacion,
  s.proximo_vencimiento,
  round(s.monto_facturado)::bigint as monto_facturado,
  round(least(s.pago_minimo, s.monto_facturado))::bigint as pago_minimo,
  round(s.pagado)::bigint as pagado,
  (s.proximo_vencimiento + interval '1 month')::date as vencimiento_estimado,
  s.contado_sin_facturar::bigint as contado_sin_facturar,
  s.cuotas_declaradas::bigint as cuotas_declaradas,
  s.cuotas_mes::bigint as cuotas_mes,
  s.mes_cuotas,
  round(s.saldo_vencido)::bigint as saldo_vencido,
  round(s.contado_sin_facturar + s.cuotas_declaradas + s.cuotas_mes + s.saldo_vencido)::bigint as estimado
from saldos s;

create or replace view finanzas.pagos_ciclo with (security_invoker = true) as
with actual as (
  select u.usuario_id, c.ciclo, c.inicio as ciclo_inicio, c.fin as ciclo_fin
  from finanzas.usuario u
  cross join finanzas.ciclo_actual() c
),
ciclos as (
  select usuario_id, ciclo, ciclo_inicio as inicio, ciclo_fin as fin, 0 as n from actual
  union all
  select usuario_id, (ciclo + interval '1 month')::date, ciclo_fin + 1, (ciclo_fin + interval '1 month')::date, 1 from actual
),
fijo as (
  select
    c.usuario_id, c.ciclo, c.n, 'fijo:' || p.pago_fijo_id as clave, 'pago_fijo'::text as origen, p.nombre, null::text as acreedor,
    x.fecha, p.monto, p.monto as monto_minimo, 0::bigint as pagado_banco, false as automatico, false as estimado
  from ciclos c
  join finanzas.pago_fijo p on p.usuario_id = c.usuario_id and p.activo
  cross join lateral (select finanzas.fecha_en_ciclo(c.inicio, c.fin, p.dia_vencimiento) as fecha) x
  where (p.desde is null or x.fecha >= p.desde)
    and (p.hasta is null or x.fecha <= p.hasta)
    and not (extract(month from x.fecha)::int = any (p.meses_pausa))
),
manual as (
  select
    c.usuario_id, c.ciclo, c.n, 'manual:' || d.deuda_manual_id, 'deuda_manual', d.nombre, d.acreedor,
    coalesce(case when d.dia_pago is not null then finanzas.fecha_en_ciclo(c.inicio, c.fin, d.dia_pago) end, d.proximo_pago),
    coalesce(d.cuota_fija, d.cuota_minima), coalesce(d.cuota_minima, d.cuota_fija), 0::bigint, false, false
  from ciclos c
  join finanzas.deuda_manual d on d.usuario_id = c.usuario_id and d.activo and d.saldo > 0 and coalesce(d.cuotas_restantes, 1) > 0
  where coalesce(d.cuota_fija, d.cuota_minima, 0) > 0
    and (d.dia_pago is not null or d.proximo_pago between c.inicio and c.fin)
),
tarjeta as (
  select
    c.usuario_id, c.ciclo, c.n, 'tarjeta:' || t.banco || ':' || t.nombre, 'tarjeta', t.nombre, t.banco,
    t.proximo_vencimiento, t.monto_facturado, t.pago_minimo, t.pagado, true, false
  from ciclos c
  join finanzas.estimacion_tarjeta t on t.usuario_id = c.usuario_id and t.proximo_vencimiento between c.inicio and c.fin
  union all
  select
    c.usuario_id, c.ciclo, c.n, 'tarjeta:' || t.banco || ':' || t.nombre, 'tarjeta', t.nombre, t.banco,
    t.vencimiento_estimado, t.estimado, null::bigint, 0::bigint, true, true
  from ciclos c
  join ciclos c0 on c0.usuario_id = c.usuario_id and c0.n = 0
  join finanzas.estimacion_tarjeta t on t.usuario_id = c.usuario_id and t.proximo_vencimiento between c0.inicio and c0.fin
  where c.n = 1
),
credito_base as (
  select d.usuario_id, d.banco, d.tipo, d.nombre, d.moneda, d.valor_cuota, extract(day from d.proximo_vencimiento)::int as dia
  from finanzas.deuda_producto d
  where d.tipo in ('hipotecario', 'consumo') and coalesce(d.saldo_deuda_clp, 1) > 0
),
credito as (
  select
    c.usuario_id, c.ciclo, c.n, 'credito:' || k.banco || ':' || k.nombre,
    case k.tipo when 'hipotecario' then 'dividendo' else 'credito' end, k.nombre, k.banco, x.fecha,
    coalesce(nullif(q.monto, 0), case when k.moneda = 'CLP' then round(k.valor_cuota)::bigint end, nullif(p.pagado, 0), u.ultimo) as monto,
    null::bigint, coalesce(p.pagado, 0), true, q.monto is null and k.moneda <> 'CLP' and p.pagado is null
  from ciclos c
  join credito_base k on k.usuario_id = c.usuario_id
  cross join lateral (select case when k.dia is not null then finanzas.fecha_en_ciclo(c.inicio, c.fin, k.dia) end as fecha) x
  left join finanzas.deuda_cuota_mes q
    on q.usuario_id = k.usuario_id and q.banco = k.banco and q.tipo = k.tipo and q.nombre = k.nombre
   and q.mes = date_trunc('month', coalesce(x.fecha, c.fin))::date
  cross join lateral (
    select sum(-m.monto)::bigint as pagado
    from finanzas.movimiento m
    where m.usuario_id = k.usuario_id and m.banco = k.banco and m.producto_tipo = 'cuenta' and m.monto < 0
      and m.fecha between c.inicio and c.fin
      and case k.tipo when 'hipotecario' then m.glosa ilike '%hipotec%' else m.categoria = 'pago_credito' end
  ) p
  left join lateral (
    select -m.monto::bigint as ultimo
    from finanzas.movimiento m
    where m.usuario_id = k.usuario_id and m.banco = k.banco and m.producto_tipo = 'cuenta' and m.monto < 0
      and case k.tipo when 'hipotecario' then m.glosa ilike '%hipotec%' else m.categoria = 'pago_credito' end
    order by m.fecha desc
    limit 1
  ) u on true
),
items as (
  select * from fijo
  union all select * from manual
  union all select * from tarjeta
  union all select * from credito
),
estado as (
  select
    i.*,
    mk.pagado as marcado,
    pm.monto as pagado_manual,
    ef.v as pagado_efectivo,
    case
      when mk.pagado then 'pagado'
      when mk.pagado = false then 'pendiente'
      when i.monto > 0 and ef.v >= 0.99 * i.monto then 'pagado'
      when i.origen = 'tarjeta' and i.monto_minimo is not null and ef.v > 0 and ef.v >= 0.99 * i.monto_minimo then 'minimo'
      else 'pendiente'
    end as estado
  from items i
  left join finanzas.pago_marcado mk on mk.usuario_id = i.usuario_id and mk.ciclo = i.ciclo and mk.clave = i.clave
  cross join lateral (
    select coalesce(sum(p.monto), 0)::bigint as monto
    from finanzas.pago_manual p
    where p.usuario_id = i.usuario_id and p.ciclo = i.ciclo and p.clave = i.clave
  ) pm
  cross join lateral (select greatest(i.pagado_banco, pm.monto) as v) ef
  where coalesce(i.monto, 0) > 0
)
select
  e.usuario_id, e.ciclo, c.inicio as ciclo_inicio, c.fin as ciclo_fin, e.n = 0 as en_curso,
  e.clave, e.origen, e.nombre, e.acreedor, e.fecha, e.monto, e.monto_minimo, e.pagado_banco,
  e.automatico, e.estimado, e.marcado, e.estado,
  case
    when e.estado = 'pagado' then 0
    when e.estado = 'minimo' and e.fecha <= finanzas.hoy_chile() then 0
    else greatest(e.monto - e.pagado_efectivo, 0)
  end::bigint as por_pagar,
  case
    when e.estado in ('pagado', 'minimo') then 0
    else greatest(coalesce(e.monto_minimo, e.monto) - e.pagado_efectivo, 0)
  end::bigint as por_pagar_minimo,
  case
    when e.estado = 'minimo' and e.fecha <= finanzas.hoy_chile() then least(e.pagado_efectivo, e.monto)
    else e.monto
  end::bigint as comprometido,
  e.pagado_manual
from estado e
join ciclos c on c.usuario_id = e.usuario_id and c.ciclo = e.ciclo;

create view finanzas.comprometido_proximo with (security_invoker = true) as
with estimacion as materialized (
  select * from finanzas.estimacion_tarjeta
)
select
  p.usuario_id,
  p.ciclo,
  p.ciclo_inicio,
  p.ciclo_fin,
  p.clave,
  p.origen,
  p.nombre,
  p.acreedor,
  p.fecha,
  p.monto,
  p.por_pagar,
  p.estimado,
  e.contado_sin_facturar,
  e.cuotas_declaradas as cuotas_nuevas,
  e.cuotas_mes as cuotas_tarjeta,
  e.saldo_vencido
from finanzas.pagos_ciclo p
left join estimacion e
  on p.origen = 'tarjeta' and p.estimado
 and e.usuario_id = p.usuario_id and p.clave = 'tarjeta:' || e.banco || ':' || e.nombre
where not p.en_curso;

create view finanzas.comprometido_proximo_resumen with (security_invoker = true) as
with items as (
  select * from finanzas.comprometido_proximo
)
select
  i.usuario_id,
  i.ciclo,
  min(i.ciclo_inicio) as ciclo_inicio,
  min(i.ciclo_fin) as ciclo_fin,
  sum(i.monto)::bigint as total,
  coalesce(sum(i.monto) filter (where i.origen = 'tarjeta' and not i.estimado), 0)::bigint as tarjetas_facturadas,
  coalesce(sum(i.monto) filter (where i.origen = 'tarjeta' and i.estimado), 0)::bigint as tarjetas_estimadas,
  coalesce(sum(i.contado_sin_facturar), 0)::bigint as contado_sin_facturar,
  coalesce(sum(i.cuotas_tarjeta), 0)::bigint as cuotas_tarjeta,
  coalesce(sum(i.cuotas_nuevas), 0)::bigint as cuotas_nuevas,
  coalesce(sum(i.saldo_vencido), 0)::bigint as saldo_vencido,
  coalesce(sum(i.monto) filter (where i.origen = 'credito'), 0)::bigint as creditos,
  coalesce(sum(i.monto) filter (where i.origen = 'dividendo'), 0)::bigint as dividendo,
  coalesce(sum(i.monto) filter (where i.origen = 'pago_fijo'), 0)::bigint as pagos_fijos,
  coalesce(sum(i.monto) filter (where i.origen = 'deuda_manual'), 0)::bigint as deudas_manuales,
  sum(i.por_pagar)::bigint as por_pagar,
  r.ingreso_referencia,
  (r.ingreso_referencia - sum(i.monto))::bigint as margen
from items i
left join finanzas.ingreso_referencia r on r.usuario_id = i.usuario_id
group by i.usuario_id, i.ciclo, r.ingreso_referencia;

create or replace view finanzas.credito_mes with (security_invoker = true) as
with meses as (
  select (date_trunc('month', finanzas.hoy_chile()) - make_interval(months => n))::date as mes
  from generate_series(0, 5) n
)
select
  u.usuario_id,
  m.mes,
  coalesce(cc.monto, 0)::bigint as compras_cuotas_monto,
  coalesce(cc.cantidad, 0)::int as compras_cuotas_cantidad,
  coalesce(dc.monto, 0)::bigint as cuotas_mes,
  coalesce(p.ingreso_mensual_neto, ir.ingresos)::bigint as ingreso_referencia,
  round(100.0 * coalesce(dc.monto, 0) / nullif(coalesce(p.ingreso_mensual_neto, ir.ingresos), 0), 1) as carga_porcentaje,
  dc.mes as mes_cuotas
from finanzas.usuario u
cross join meses m
left join finanzas.perfil p on p.usuario_id = u.usuario_id
left join lateral (
  select sum(abs(coalesce(mv.monto_total_compra, mv.monto))) as monto, count(*) as cantidad
  from finanzas.movimiento_categorizado mv
  where mv.usuario_id = u.usuario_id
    and mv.producto_tipo = 'tarjeta'
    and mv.tipo_flujo = 'gasto'
    and mv.cuotas_total > 1
    and (
      (mv.cuota_actual = 1 and mv.fecha_imputacion >= m.mes and mv.fecha_imputacion < m.mes + interval '1 month')
      or (mv.cuota_actual is null and mv.fecha >= m.mes and mv.fecha < m.mes + interval '1 month')
    )
) cc on true
left join lateral (
  select sum(d.monto) as monto, min(d.mes) as mes
  from finanzas.deuda_cuota_mes d
  where d.usuario_id = u.usuario_id
    and d.mes = case
      when m.mes = date_trunc('month', finanzas.hoy_chile())::date then (
        select min(d2.mes)
        from finanzas.deuda_cuota_mes d2
        where d2.usuario_id = d.usuario_id and d2.banco = d.banco and d2.tipo = d.tipo and d2.nombre = d.nombre
          and d2.mes >= m.mes
      )
      else m.mes
    end
) dc on true
left join lateral (
  select round(avg(r.ingresos)) as ingresos
  from (
    select r.ingresos
    from finanzas.resumen_mensual r
    where r.usuario_id = u.usuario_id and r.mes < m.mes and r.ingresos > 0
    order by r.mes desc
    limit 3
  ) r
) ir on true;

revoke all on finanzas.estimacion_tarjeta, finanzas.comprometido_proximo, finanzas.comprometido_proximo_resumen from public, anon;
grant select on finanzas.estimacion_tarjeta, finanzas.comprometido_proximo, finanzas.comprometido_proximo_resumen to authenticated;
grant all on finanzas.estimacion_tarjeta, finanzas.comprometido_proximo, finanzas.comprometido_proximo_resumen to service_role;
