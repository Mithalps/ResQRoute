"""Synthetic seed data (T3). Pure data: no database access, no secrets.

Every hospital, person, address, unit and email here is fictional and made up for demonstration. Nothing connects to,
or represents, a real hospital, ambulance service, emergency network or person. Account e-mail addresses use the
reserved `.test` domain (RFC 2606), which can never be registered or delivered to.

Hospitals and ambulances mirror the front-end demo dataset (`lib/dispatch/demo-data.ts`) so identifiers (`hsp-*`,
`amb-*`) match between demo mode and HTTP mode. Operational state (incidents, offers, audit events, which unit is
assigned to what) is deliberately NOT seeded: ambulances start idle and every hospital starts with the capacity below.
"""

import uuid

# Fixed namespace: user ids are uuid5(NAMESPACE, email), so re-seeding always yields the same ids.
USER_ID_NAMESPACE = uuid.UUID("6f1d2c4a-8b3e-4f57-9a10-5c2e7d9b0a31")

KNOWN_CAPABILITIES = frozenset(
    {"trauma_l1", "neurosurgery", "orthopaedics", "burns", "paediatric", "cardiac_cath", "ct_24h", "icu"}
)
AMBULANCE_STATUSES = frozenset(
    {"available", "assigned", "en_route_scene", "on_scene", "transporting", "at_hospital", "out_of_service"}
)


def _hospital(id, name, short_name, address, lat, lng, x, y, capabilities, status, ed, icu, trauma_bay, window):
    return {
        "id": id, "name": name, "short_name": short_name, "address": address, "lat": lat, "lng": lng,
        "pos_x": x, "pos_y": y, "capabilities": list(capabilities), "status": status,
        "ed_available": ed[0], "ed_total": ed[1], "icu_available": icu[0], "icu_total": icu[1],
        "trauma_bay_open": trauma_bay, "response_window_sec": window,
    }


# sort_order is assigned from list position (1-based) when seeding.
HOSPITALS = [
    _hospital("hsp-stmary", "St Mary's Major Trauma Centre", "St Mary's", "1 Infirmary Row", 51.51842, -0.17205, 30, 30,
              ["trauma_l1", "neurosurgery", "orthopaedics", "ct_24h", "icu", "cardiac_cath"], "limited", (2, 40), (1, 16), False, 90),
    _hospital("hsp-riverside", "Royal Riverside University Hospital", "Riverside", "200 Embankment Road", 51.49871, -0.11652, 66, 62,
              ["trauma_l1", "neurosurgery", "orthopaedics", "burns", "paediatric", "ct_24h", "icu"], "open", (6, 48), (4, 20), True, 90),
    _hospital("hsp-northgate", "Northgate General Hospital", "Northgate", "45 Northgate Avenue", 51.53311, -0.10584, 72, 16,
              ["orthopaedics", "ct_24h", "icu", "cardiac_cath"], "open", (9, 32), (3, 12), True, 120),
    _hospital("hsp-harbourside", "Harbourside Community Hospital", "Harbourside", "9 Quay Street", 51.50412, -0.08133, 88, 46,
              ["orthopaedics", "ct_24h"], "open", (5, 18), (0, 4), True, 120),
    _hospital("hsp-westfield", "Westfield Regional Hospital", "Westfield", "310 Western Parkway", 51.50733, -0.21418, 8, 58,
              ["trauma_l1", "orthopaedics", "ct_24h", "icu", "cardiac_cath"], "diversion", (0, 30), (0, 10), False, 90),
    _hospital("hsp-eastbrook", "Eastbrook Children's and General", "Eastbrook", "12 Brook Lane", 51.48655, -0.13921, 44, 84,
              ["paediatric", "orthopaedics", "ct_24h", "icu"], "open", (7, 24), (2, 8), True, 120),
]


def _ambulance(id, call_sign, level, crew, status, x, y, base_name):
    return {
        "id": id, "call_sign": call_sign, "level": level, "crew": list(crew), "status": status,
        "pos_x": x, "pos_y": y, "base_name": base_name, "incident_id": None,
    }


# All units start idle at their station (incident_id NULL): no incident is seeded for them to be assigned to.
AMBULANCES = [
    _ambulance("amb-09", "A-09", "ALS", ["P. Mensah", "L. Ortiz"], "available", 56, 70, "Central station"),
    _ambulance("amb-14", "A-14", "ALS", ["R. Chen", "S. Haddad"], "available", 60, 30, "North station"),
    _ambulance("amb-22", "A-22", "ALS", ["M. Novak", "T. Afolabi"], "available", 47, 52, "Central station"),
    _ambulance("amb-31", "A-31", "BLS", ["J. Park", "E. Walsh"], "available", 80, 30, "East station"),
    _ambulance("amb-05", "A-05", "ALS", ["K. Iyer", "D. Brennan"], "available", 16, 40, "West station"),
    _ambulance("amb-26", "A-26", "BLS", ["F. Rossi", "N. Kowalski"], "available", 36, 72, "South station"),
    _ambulance("amb-17", "A-17", "ALS", ["H. Sato", "B. Okoro"], "out_of_service", 22, 18, "West station · vehicle check"),
]


def _user(email, display_name, initials, role, role_label, hospital_id=None):
    return {
        "id": str(uuid.uuid5(USER_ID_NAMESPACE, email)), "email": email, "display_name": display_name,
        "initials": initials, "role": role, "role_label": role_label, "hospital_id": hospital_id,
    }


# Passwords are never stored here: they come from SEED_USER_PASSWORD at seed time and are hashed with Argon2.
USERS = [
    _user("d.okafor@resqroute.test", "D. Okafor", "DO", "dispatcher", "Senior dispatcher"),
    _user("s.lindqvist@resqroute.test", "S. Lindqvist", "SL", "supervisor", "Shift supervisor"),
    _user("a.rahman@stmary.resqroute.test", "A. Rahman", "AR", "hospital_staff", "ED charge nurse", "hsp-stmary"),
    _user("j.moreau@riverside.resqroute.test", "J. Moreau", "JM", "hospital_staff", "ED charge nurse", "hsp-riverside"),
    _user("c.adeyemi@northgate.resqroute.test", "C. Adeyemi", "CA", "hospital_staff", "ED charge nurse", "hsp-northgate"),
    _user("p.nakamura@harbourside.resqroute.test", "P. Nakamura", "PN", "hospital_staff", "ED charge nurse", "hsp-harbourside"),
    _user("o.fischer@westfield.resqroute.test", "O. Fischer", "OF", "hospital_staff", "ED charge nurse", "hsp-westfield"),
    _user("v.santos@eastbrook.resqroute.test", "V. Santos", "VS", "hospital_staff", "ED charge nurse", "hsp-eastbrook"),
]
