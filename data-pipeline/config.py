"""Settings of the pipeline that affect the produced graphs. They are the same for every graph."""

# Speed in km/h for roads without a usable `maxspeed` tag, by `highway` type.
HIGHWAY_SPEEDS_KPH: dict[str, float] = {
    "motorway": 110,
    "motorway_link": 60,
    "trunk": 90,
    "trunk_link": 50,
    "primary": 60,
    "primary_link": 40,
    "secondary": 50,
    "secondary_link": 40,
    "tertiary": 50,
    "tertiary_link": 40,
    "unclassified": 40,
    "residential": 40,
    "living_street": 20,
}
FALLBACK_SPEED_KPH = 40.0

# Named `maxspeed` values used in the data.
IMPLICIT_MAXSPEEDS_KPH: dict[str, float] = {
    "UA:living_street": 20,
    "UA:urban": 50,
    "UA:rural": 90,
    "UA:trunk": 110,
    "UA:motorway": 130,
    "RU:living_street": 20,
    "RU:urban": 60,
    "RU:rural": 90,
    "RU:motorway": 110,
}
# A tag outside this range is a mistake: it would distort the time heuristic of the whole graph.
SPEED_LIMITS_KPH = (3.0, 130.0)

# The drivable-road filter of OSMnx 2.x (`network_type="drive"`): a way is rejected when the tag
# value contains a match of the pattern. `tests/test_builder.py` compares this with OSMnx itself.
DRIVE_EXCLUDE: dict[str, str] = {
    "area": "yes",
    "access": "private",
    "highway": "abandoned|bridleway|bus_guideway|construction|corridor|cycleway|elevator|"
    "escalator|footway|no|path|pedestrian|planned|platform|proposed|raceway|razed|rest_area|"
    "service|services|steps|track",
    "motor_vehicle": "no",
    "motorcar": "no",
    "service": "alley|driveway|emergency_access|parking|parking_aisle|private",
}

# Road classes of the national graph.
NATIONAL_HIGHWAYS = frozenset(
    kind + suffix
    for kind in ("motorway", "trunk", "primary", "secondary")
    for suffix in ("", "_link")
)

# The radius OSMnx uses for edge lengths. `packages/graph` must use the same one,
# otherwise the straight-line heuristic could exceed an edge length.
EARTH_RADIUS_M = 6_371_009.0

# A town farther than this from every vertex of a graph is not offered as its anchor.
MAX_ANCHOR_DISTANCE_M = 5000.0

# Administrative centres of the 24 oblasts and Kyiv (Simferopol for the AR of Crimea).
# An anchor with one of these names is marked `oblast_centre`: E7 gives a summary of their pairs.
OBLAST_CENTRES = frozenset(
    "Київ Харків Дніпро Одеса Донецьк Львів Запоріжжя Миколаїв Луганськ Вінниця Сімферополь "
    "Полтава Херсон Чернігів Черкаси Хмельницький Суми Житомир Чернівці Рівне Кропивницький "
    "Івано-Франківськ Луцьк Тернопіль Ужгород".split()
)

# When a graph is built around a town, its component is the one with most junctions this close.
COMPONENT_SEARCH_RADIUS_M = 3000.0

# A graph keeping less of its road length than this is reported unless marked `partial`.
EXPECTED_KEPT_SHARE = 0.95

# Bump when the extraction or the construction of graphs changes: it invalidates the cache.
BUILDER_VERSION = 2
