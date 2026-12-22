# Web — Finanzas Personales Chile

App SvelteKit 2 (Svelte 5) que muestra las tablas del esquema `finanzas` de Supabase definidas en
`spec/CONTRATO_PRESENTACION.md`: caja y tarjetas, consumo del mes, diario, categorías, alertas de presupuesto, plan de ajuste, deudas, salir de deudas, pagos fijos, anotador de compras con sobres y movimientos.

El Resumen muestra cuánto puedes gastar hoy, los topes de gasto, el plan de deudas, lo comprometido del próximo sueldo y
los avisos (ADR-013). Los topes, el orden del plan y el colchón se configuran en `/ajustes` ("Topes y plan");
lo que llega sin categoría, las compras en cuotas sin número de cuotas y las reglas por comercio se ordenan en
`/categorizar`, y la categoría de cualquier movimiento se cambia desde `/movimientos`, `/diario` o `/categorias`; la caja del
ciclo y el consumo del mes están en `/mes`, y la carga de cuotas y los topes de crédito en `/deudas`. Movimientos y gasto
diario se leen de las vistas categorizadas (`movimiento_categorizado`, `gasto_diario_categorizado`); sin las migraciones
0014–0017 la app vuelve a las tablas publicadas y el Resumen avisa que falta actualizar la base.

Las tablas y vistas de la migración 0003 (caja, pagos fijos, deudas manuales, sobres) son opcionales: si faltan, cada pantalla lo avisa y el resto sigue funcionando. `npx vitest run` corre las pruebas de la lógica pura (simulador de deudas, caja, topes, categorización y la del demo).

## Modo demostración

Sin `PUBLIC_SUPABASE_URL` ni `PUBLIC_SUPABASE_ANON_KEY` la app usa datos sintéticos (`src/lib/demo/`) y no pide login.
Las alertas, el perfil, los pagos fijos, las deudas anotadas, los sobres y las compras anotadas editados en demo viven en memoria del servidor y se pierden al reiniciarlo;
las vistas de alertas y plan se replican en `src/lib/demo/calculos.ts` con las mismas fórmulas que la migración 0002, y las de
categorización, topes, plan de deudas y avisos en `src/lib/demo/categorizacion.ts` y `src/lib/demo/plan.ts` (0014–0017).
Las categorías corregidas, las cuotas declaradas, los topes, el plan y el colchón editados en demo también viven en memoria.

```sh
npm install
npm run dev        # http://localhost:5173
npm run check      # svelte-check
npm run build && npm run preview
```

## Conectar Supabase

1. Copia `.env.example` a `.env` y completa `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_ANON_KEY` (clave anónima, nunca la service key).
2. En Supabase: exponer el esquema `finanzas` en *Settings → API → Exposed schemas*; RLS activo en todas las tablas.
3. En *Authentication → URL Configuration* agrega `https://<tu-dominio>/auth/confirmar` (y `http://localhost:5173/auth/confirmar`) como Redirect URL.
4. El login es por enlace mágico. Un usuario sin fila en `finanzas.usuario` con su `auth_user_id` ve un aviso de "sin datos vinculados".

Toda la lectura pasa por `src/lib/datos/` (`FuenteDatos`), con implementación Supabase y demo; las consultas corren en el servidor con la sesión del usuario (cookies vía `@supabase/ssr`).

## Desplegar en Vercel

- Importa el repo y define **Root Directory = `web`** (framework SvelteKit, se detecta solo; adapter `@sveltejs/adapter-vercel`, runtime Node 22).
- Variables de entorno: `PUBLIC_SUPABASE_URL` y `PUBLIC_SUPABASE_ANON_KEY`. Sin ellas el despliegue queda en modo demostración.
