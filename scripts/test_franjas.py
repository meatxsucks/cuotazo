"""Prueba las franjas programadas y su desfase, sin red ni base."""
import datetime as dt

from trabajador_actualizacion import DESFASE_MAXIMO, HORAS_PROGRAMADAS, ZONA, inicio_franja


def a_las(hora, minuto=0, dia=dt.date(2026, 12, 22)):
    return dt.datetime.combine(dia, dt.time(hora, minuto), ZONA)


assert HORAS_PROGRAMADAS == (7, 13, 20)
for n in range(365):
    dia = dt.date(2026, 1, 1) + dt.timedelta(days=n)
    assert inicio_franja(a_las(6, 59, dia)) is None
    anterior = None
    for hora in HORAS_PROGRAMADAS:
        inicio = inicio_franja(a_las(hora, DESFASE_MAXIMO, dia))
        assert inicio.date() == dia and inicio.hour == hora and inicio.minute < DESFASE_MAXIMO
        # Antes del desfase sigue vigente la franja anterior; desde él, la nueva, siempre igual
        assert inicio_franja(inicio - dt.timedelta(seconds=1)) == anterior
        assert inicio_franja(inicio) == inicio
        assert inicio_franja(inicio + dt.timedelta(hours=3, minutes=17)) == inicio
        anterior = inicio

# Despertar tarde entrega solo la franja vigente
assert inicio_franja(a_las(15)).hour == 13
assert inicio_franja(a_las(23, 59)).hour == 20
# El desfase varía entre días
assert len({inicio_franja(a_las(8, 0, dt.date(2026, 3, d))).minute for d in range(1, 29)}) > 5
print("franjas OK")
