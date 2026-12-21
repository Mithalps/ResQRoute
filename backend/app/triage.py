"""Rule-based provisional triage. Mirrors `provisionalTriage` in lib/dispatch/citizen.ts.

It is not a diagnosis: it seeds severity and required capabilities so matching can start,
and the dispatcher reviews it during verification.
"""

ACCIDENT_LABELS = {
    "two_wheeler": "Two-wheeler",
    "car_collision": "Car collision",
    "pedestrian": "Pedestrian hit",
    "heavy_vehicle": "Bus or truck",
    "single_vehicle": "Single vehicle",
    "other": "Other / not sure",
}

PATIENTS_FOR_ESTIMATE = {"1": 1, "2": 2, "3-5": 4, "6+": 6, "unknown": 1}

# id -> (label, severity, capabilities, injury | None)
OBSERVATIONS: dict[str, tuple[str, str, list[str], dict | None]] = {
    "not_responding": ("Not responding", "critical", ["trauma_l1", "ct_24h", "icu"],
                       {"area": "Responsiveness", "description": "Person not responding (reported by bystander)", "severity": "critical"}),
    "breathing_difficulty": ("Trouble breathing", "critical", ["trauma_l1", "icu"],
                             {"area": "Breathing", "description": "Breathing difficulty observed", "severity": "critical"}),
    "heavy_bleeding": ("Heavy bleeding", "critical", ["trauma_l1"],
                       {"area": "Bleeding", "description": "Heavy bleeding observed", "severity": "critical"}),
    "trapped": ("Someone trapped", "serious", ["trauma_l1", "orthopaedics"],
                {"area": "Entrapment", "description": "Person trapped in vehicle", "severity": "serious"}),
    "head_injury": ("Visible head injury", "serious", ["neurosurgery", "ct_24h"],
                    {"area": "Head", "description": "Visible head injury", "severity": "serious"}),
    "cannot_move": ("Can't move a limb", "serious", ["orthopaedics"],
                    {"area": "Limb", "description": "Unable to move limb, possible fracture", "severity": "serious"}),
    "burns": ("Fire or burns", "serious", ["burns"],
              {"area": "Burns", "description": "Fire or burns at scene", "severity": "serious"}),
    "child_involved": ("Child involved", "stable", ["paediatric"], None),
    "walking_talking": ("Everyone walking and talking", "stable", [],
                        {"area": "General", "description": "Injured people walking and talking", "severity": "minor"}),
}

SEVERITY_RANK = {"stable": 0, "serious": 1, "critical": 2}


def provisional_triage(accident_type: str, injured: str, observations: list[str]) -> dict:
    rules = [(oid, OBSERVATIONS[oid]) for oid in OBSERVATIONS if oid in observations]
    severity = "stable"
    for _, (_, rule_severity, _, _) in rules:
        if SEVERITY_RANK[rule_severity] > SEVERITY_RANK[severity]:
            severity = rule_severity

    patients = PATIENTS_FOR_ESTIMATE[injured]
    high_energy = accident_type in ("pedestrian", "heavy_vehicle")
    if severity == "stable" and "walking_talking" not in observations and (high_energy or patients >= 3):
        severity = "serious"

    capabilities: list[str] = ["ct_24h"]
    if severity == "critical":
        capabilities.append("trauma_l1")
    if severity != "stable" and len(capabilities) == 1:
        capabilities.append("orthopaedics")
    for _, (_, _, rule_caps, _) in rules:
        for cap in rule_caps:
            if cap not in capabilities:
                capabilities.append(cap)
    if severity == "stable" and "trauma_l1" in capabilities:
        capabilities.remove("trauma_l1")

    injuries = [rule[3] for _, rule in rules if rule[3]]
    if not injuries:
        injuries = [{"area": "Unknown", "description": "No observations given. Caller did not describe injuries.", "severity": "minor"}]

    observed_labels = [rule[0] for _, rule in rules]
    return {
        "severity": severity,
        "patients": patients,
        "required_capabilities": capabilities,
        "injuries": injuries,
        "observed_labels": observed_labels,
    }


DEMO_BOUNDS = {"north": 51.54, "south": 51.48, "west": -0.225, "east": -0.07}


def map_point_to_gps(x: float, y: float) -> tuple[float, float]:
    lat = DEMO_BOUNDS["north"] - (y / 100) * (DEMO_BOUNDS["north"] - DEMO_BOUNDS["south"])
    lng = DEMO_BOUNDS["west"] + (x / 100) * (DEMO_BOUNDS["east"] - DEMO_BOUNDS["west"])
    return round(lat, 5), round(lng, 5)
