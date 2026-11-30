"""Settings of the pipeline that affect the produced graphs."""

# Speed in km/h for roads without a `maxspeed` tag, by `highway` type.
# Types missing here get the mean of the tagged speeds of that type, else FALLBACK_SPEED_KPH.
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

NETWORK_TYPE = "drive"

# The radius OSMnx uses for edge lengths. `packages/graph` must use the same one,
# otherwise the straight-line heuristic could exceed an edge length.
EARTH_RADIUS_M = 6_371_009.0
