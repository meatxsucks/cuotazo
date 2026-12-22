"""Valida las reglas de negocio por banco: esquema, bandas del impuesto y ausencia de datos sensibles."""
import json
import re
import sys
from pathlib import Path

try:
    import yaml
except ImportError:
    print(f"PyYAML no está instalado en {sys.executable}; no se validan las reglas (usar un intérprete con PyYAML)")
    sys.exit(2)

DIR = Path(__file__).resolve().parent.parent / "reglas" / "bancos"
ARCHIVOS = ("comun", "santander", "falabella", "bci")
TIPOS = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}

FECHA = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
DECRETO = re.compile(r"(DECRETO LEY|DL)\s*3475", re.I)
SENSIBLES = {
    "cuatro o más dígitos seguidos (tarjeta, cuenta o monto)": re.compile(r"\d{4,}"),
    "RUT": re.compile(r"\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b"),
    "monto con signo peso": re.compile(r"\$\s*\d"),
    "monto con separador de miles": re.compile(r"\b[1-9]\d{0,2}(\.\d{3})+\b"),
    "terminación de tarjeta": re.compile(r"[*•]\s*\d{2,}"),
}


def es_tipo(valor, tipo):
    """Indica si el valor calza con un tipo de JSON Schema."""
    if tipo == "integer":
        return isinstance(valor, int) and not isinstance(valor, bool)
    if tipo == "number":
        return isinstance(valor, (int, float)) and not isinstance(valor, bool)
    return isinstance(valor, TIPOS[tipo])


def validar(valor, esq, raiz, ruta="$"):
    """Errores del valor contra el subconjunto de JSON Schema que usa esquema.json."""
    if "$ref" in esq:
        esq = raiz["$defs"][esq["$ref"].rsplit("/", 1)[1]]
    errores = []
    tipos = esq.get("type")
    if tipos and not any(es_tipo(valor, t) for t in ([tipos] if isinstance(tipos, str) else tipos)):
        return [f"{ruta}: se esperaba {tipos}, llegó {type(valor).__name__}"]
    if "enum" in esq and valor not in esq["enum"]:
        errores.append(f"{ruta}: {valor!r} no está en {esq['enum']}")
    if isinstance(valor, str) and "pattern" in esq and not re.search(esq["pattern"], valor):
        errores.append(f"{ruta}: {valor!r} no calza con {esq['pattern']}")
    if es_tipo(valor, "number"):
        if "minimum" in esq and valor < esq["minimum"]:
            errores.append(f"{ruta}: {valor} < {esq['minimum']}")
        if "maximum" in esq and valor > esq["maximum"]:
            errores.append(f"{ruta}: {valor} > {esq['maximum']}")
    if isinstance(valor, dict):
        errores += [f"{ruta}: falta {k}" for k in esq.get("required", []) if k not in valor]
        props, extra = esq.get("properties", {}), esq.get("additionalProperties", True)
        for k, v in valor.items():
            if "propertyNames" in esq:
                errores += validar(k, esq["propertyNames"], raiz, f"{ruta}.{k} (nombre)")
            if k in props:
                errores += validar(v, props[k], raiz, f"{ruta}.{k}")
            elif extra is False:
                errores.append(f"{ruta}: clave no permitida {k}")
            elif isinstance(extra, dict):
                errores += validar(v, extra, raiz, f"{ruta}.{k}")
    if isinstance(valor, list) and "items" in esq:
        for i, v in enumerate(valor):
            errores += validar(v, esq["items"], raiz, f"{ruta}[{i}]")
    return errores


def errores_esquema(doc, esquema):
    """Valida con jsonschema si está instalado; si no, con el validador propio."""
    try:
        import jsonschema
    except ImportError:
        return validar(doc, esquema, esquema)
    return [f"{'.'.join(map(str, e.path)) or '$'}: {e.message}" for e in jsonschema.Draft202012Validator(esquema).iter_errors(doc)]


def errores_bandas(imp):
    """Bandas ordenadas, sin solaparse con su tolerancia y con cuotas crecientes."""
    bandas, tol, errores = imp.get("bandas") or [], imp.get("tolerancia_pct", 0), []
    for i, b in enumerate(bandas):
        if b["desde_pct"] > b["hasta_pct"]:
            errores.append(f"banda {i}: desde > hasta")
        if (b.get("o_mas") or b.get("ambigua")) and i != len(bandas) - 1:
            errores.append(f"banda {i}: solo la última puede ser abierta o ambigua")
    for a, b in zip(bandas, bandas[1:]):
        if a["hasta_pct"] + tol >= b["desde_pct"] - tol:
            errores.append(f"bandas de {a['cuotas']} y {b['cuotas']} cuotas se solapan con tolerancia {tol}")
        if a["cuotas"] >= b["cuotas"]:
            errores.append(f"cuotas no crecen entre bandas ({a['cuotas']} -> {b['cuotas']})")
    return errores


def errores_tipos_compra(tipos):
    """Códigos únicos y cada patrón reconoce su propio sufijo y ningún otro."""
    errores, codigos = [], [t["codigo"] for t in tipos]
    if len(codigos) != len(set(codigos)):
        errores.append("códigos de tipo de compra repetidos")
    patrones = {t["codigo"]: re.compile(t["patron"]) for t in tipos}
    for t in tipos:
        glosa = f"COMERCIO DE PRUEBA {t['sufijo']}"
        calzan = [c for c, p in patrones.items() if p.search(glosa)]
        if calzan != [t["codigo"]]:
            errores.append(f"{t['codigo']}: la glosa de prueba calza con {calzan}")
    return errores


def errores_sensibles(texto, doc):
    """Busca números de tarjeta, RUT y montos en el texto y números grandes en los valores."""
    limpio = DECRETO.sub("", FECHA.sub("", texto))
    errores = [f"{nombre}: {m.group(0)!r}" for nombre, patron in SENSIBLES.items() for m in [patron.search(limpio)] if m]

    def recorrer(v, ruta):
        if isinstance(v, dict):
            for k, x in v.items():
                recorrer(x, f"{ruta}.{k}")
        elif isinstance(v, list):
            for i, x in enumerate(v):
                recorrer(x, f"{ruta}[{i}]")
        elif es_tipo(v, "number") and abs(v) >= 100:
            errores.append(f"{ruta}: número {v} parece un monto absoluto")

    recorrer(doc, "$")
    return errores


def errores_productos(doc):
    """Los ids de producto empiezan con el banco del archivo."""
    return [f"productos.{k}: id {p['producto_id']!r} no empieza con {doc['banco']}:"
            for k, p in (doc.get("productos") or {}).items()
            if p["producto_id"] is not None and not p["producto_id"].startswith(f"{doc['banco']}:")]


def por_validar(v, ruta, salida):
    """Rutas de las reglas marcadas por_validar."""
    if isinstance(v, dict):
        if v.get("estado") == "por_validar" and "fuente" in v:
            salida.append(ruta)
        for k, x in v.items():
            por_validar(x, f"{ruta}.{k}", salida)
    elif isinstance(v, list):
        for i, x in enumerate(v):
            por_validar(x, f"{ruta}[{x.get('codigo', i) if isinstance(x, dict) else i}]", salida)
    return salida


# El detector reconoce lo que debe bloquear y deja pasar decreto, fechas y porcentajes
assert errores_sensibles("tarjeta terminada en 4321", {})
assert errores_sensibles("compra de 12.990", {})
assert errores_sensibles("cargo $5", {})
assert errores_sensibles("rut 12.345.678-9", {})
assert errores_sensibles("x", {"monto": 15990})
assert not errores_sensibles("IMPTO. DECRETO LEY 3475 el 2026-12-22 con 0.015 y 0.80", {"pct": 0.62, "dias": 31})
assert errores_bandas({"tolerancia_pct": 0.02, "bandas": [{"desde_pct": 0.24, "hasta_pct": 0.26, "cuotas": 3},
                                                         {"desde_pct": 0.29, "hasta_pct": 0.30, "cuotas": 6}]})

esquema = json.loads((DIR / "esquema.json").read_text(encoding="utf-8"))
fallas, pendientes = {}, {}
for nombre in ARCHIVOS:
    ruta = DIR / f"{nombre}.yaml"
    texto = ruta.read_text(encoding="utf-8")
    doc = yaml.safe_load(texto)
    errores = errores_esquema(doc, esquema)
    if not errores:
        if doc["banco"] != nombre:
            errores.append(f"banco {doc['banco']!r} no coincide con el archivo")
        errores += errores_bandas(doc.get("impuesto_dl3475") or {})
        errores += errores_tipos_compra(doc.get("tipos_compra") or [])
        errores += errores_productos(doc)
    errores += errores_sensibles(texto, doc)
    if errores:
        fallas[nombre] = errores
    pendientes[nombre] = por_validar(doc, nombre, [])

for nombre, lista in pendientes.items():
    print(f"{nombre}: {len(lista)} reglas por validar")
    for r in lista:
        print(f"  - {r}")
if fallas:
    for nombre, errores in fallas.items():
        for e in errores:
            print(f"ERROR {nombre}: {e}")
    sys.exit(1)
print("reglas por banco OK")
