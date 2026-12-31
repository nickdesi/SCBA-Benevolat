#!/usr/bin/env python3
"""
Script d'importation et synchronisation 1-clic des matchs FFBB pour SCBA Bénévolat.

Récupère automatiquement toutes les rencontres du Stade Clermontois Basket Auvergne (9326),
leurs horaires, lieux/salles précises (nom, rue, CP, ville), et logos officiels FFBB,
puis synchronise la collection 'matches' de Firestore avec déduplication intelligente
et préservation des bénévoles déjà inscrits.
"""

import os
import sys
import re
import argparse
from datetime import datetime

# Dépendances locales
try:
    from shared import init_firebase, init_ffbb
except ImportError:
    # Si exécuté depuis la racine
    sys.path.append(os.path.join(os.path.dirname(__file__), '..'))
    from scripts.shared import init_firebase, init_ffbb

SCBA_ORGANISME_ID = 9326
SCBA_LOGO_URL = "/logo-scba.webp"

# Caches
ORGANISME_CACHE = {}
ORGANISME_LOGOS_CACHE = {
    str(SCBA_ORGANISME_ID): SCBA_LOGO_URL,
    SCBA_ORGANISME_ID: SCBA_LOGO_URL,
}
SALLE_CACHE = {}

WEEKDAYS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']
MONTHS_FR = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
]

DEFAULT_ROLES_BASE = [
    {"name": "Buvette", "capacity": 2, "icon": "🍺"},
    {"name": "Chrono", "capacity": 1, "icon": "⏱️"},
    {"name": "Table de marque", "capacity": 1, "icon": "📋"},
    {"name": "Goûter", "capacity": 0, "icon": "🍪"},
]

def format_french_date(dt: datetime) -> str:
    """Formate une date en français (ex: 'Samedi 12 Décembre 2026')"""
    weekday = WEEKDAYS_FR[dt.weekday()]
    day = dt.day
    month = MONTHS_FR[dt.month - 1]
    year = dt.year
    return f"{weekday} {day} {month} {year}"

def normalize_string(s: str) -> str:
    if not s:
        return ""
    import unicodedata
    n = unicodedata.normalize('NFD', s.lower())
    n = "".join(c for c in n if unicodedata.category(c) != 'Mn')
    return re.sub(r'\s+', ' ', n).strip()

def get_competition_division_rank(comp_name: str = "", poule_name: str = "") -> int:
    """
    Calcule le rang hiérarchique sportif d'une division (plus le score est élevé, plus la division est haute) :
    - Nationale (NM1/2/3, Élite, Championnat de France) : 3000+
    - Pré-Nationale (PNM, PNF) : 2500
    - Régionale (R1 / RMU18 : 2300, Brassage régional : 2250, R2 / Division 2 : 2200, R3 / Division 3 : 2100)
    - Pré-Régionale (PRM, PRF) : 1500
    - Départementale (Division 10 pré-région : 1400, Poule Confirmés : 1350, D1 : 1300, Standard/Phase 2 : 1250, D2 : 1200, D3 : 1100, Poule Initiés : 1050)
    """
    comp = normalize_string(comp_name).upper()
    poule = normalize_string(poule_name).upper()
    if not comp:
        return 0
    if "COUPE" in comp or "TROPHEE" in comp or "CHALLENGE" in comp:
        return 0

    if (
        "CHAMPIONNAT DE FRANCE" in comp
        or ("NATIONALE" in comp and "PRE NATIONALE" not in comp and "PRE-NATIONALE" not in comp)
        or re.search(r"\bN[MF]?\d+\b", comp)
        or "ELITE" in comp
    ):
        if "ELITE" in comp:
            return 3500
        if "DIVISION 1" in comp or re.search(r"\bN[MF]?1\b", comp):
            return 3300
        if "DIVISION 2" in comp or re.search(r"\bN[MF]?2\b", comp):
            return 3200
        if "DIVISION 3" in comp or re.search(r"\bN[MF]?3\b", comp):
            return 3100
        return 3000

    if "PRE NATIONALE" in comp or "PRE-NATIONALE" in comp or re.search(r"\bPN[MF]\b", comp):
        return 2500

    if "REGIONALE" in comp or "REGIONAL" in comp or re.search(r"\bR[MF]U?\d+", comp):
        if "BRASSAGE" in comp:
            return 2250
        if "DIVISION 1" in comp or re.search(r"\bR[MF]?1\b", comp):
            return 2300
        if "DIVISION 2" in comp or re.search(r"\bR[MF]?2\b", comp):
            return 2200
        if "DIVISION 3" in comp or re.search(r"\bR[MF]?3\b", comp):
            return 2100
        return 2300

    if "PRE REGIONALE" in comp or "PRE-REGIONALE" in comp or re.search(r"\bPR[MF]\b", comp):
        return 1500

    if "DEPARTEMENTALE" in comp or "DEPARTEMENTAL" in comp or re.search(r"\bD[MFX]U?\d+", comp):
        if "DIVISION 10" in comp or "-10" in comp:
            return 1400
        if "CONFIRME" in poule or "CONFIRME" in comp:
            return 1350
        if "INITIE" in poule or "INITIE" in comp:
            return 1050
        if "DIVISION 1" in comp or re.search(r"\bD[MF]?1\b", comp):
            return 1300
        if "DIVISION 2" in comp or re.search(r"\bD[MF]?2\b", comp):
            return 1200
        if "DIVISION 3" in comp or re.search(r"\bD[MF]?3\b", comp):
            return 1100
        return 1250

    return 0


def normalize_scba_team_name(team_raw: str, comp_name: str = "") -> str:
    """
    Normalise le nom de l'équipe SCBA au format standard de l'app (ex: 'SENIOR M1', 'SENIOR M2', 'U18 M1', etc.).
    Pour les catégories jeunes, le numéro d'équipe provient uniquement du suffixe explicite du nom d'équipe
    (ex: 'STADE CLERMONTOIS - 2' -> 2) ou de la hiérarchie de division, jamais du numéro de division/phase.
    """
    raw = (team_raw or "").upper().strip()
    comp = (comp_name or "").upper().strip()
    combined = f"{raw} {comp}".strip()

    gender = "M"
    if "MIXTE" in combined or "MIXED" in combined or re.search(r"\bDXU\d+", combined):
        gender = "MIXTE"
    elif re.search(r"\b(FEMININ|FÉMININ|FEMININE|FÉMININE|NF\d*|RF\d*|DF\d*|PNF|PRF|U\d+F\d*|SENIOR F\d*|SF\d*)\b", combined):
        gender = "F"

    if "BABY" in combined:
        return "U7 M1"
    if "MINI" in combined and not re.search(r"U\s*\d+", combined):
        return "U9 M1"

    # Détection Catégories Jeunes U7 à U21
    m_cat = re.search(r"U\s*(\d+)", raw) or re.search(r"U\s*(\d+)", comp)
    if m_cat:
        cat = f"U{m_cat.group(1)}"
        m_num = re.search(r"\b(?:M|F|MIXTE)\s*(\d+)$", raw) or re.search(r"[- ](\d+)$", raw)
        num = int(m_num.group(1)) if m_num else 1
        rank = get_competition_division_rank(comp)
        if rank >= 1400 or "COUPE" in comp:
            num = 1
        if gender == "MIXTE":
            return f"{cat} MIXTE" if num == 1 else f"{cat} MIXTE {num}"
        return f"{cat} {gender}{num}"

    # Détection Senior (PNM, RM2, RM3, DM1, DM2, DM3, PRM, etc.)
    m_num = re.search(r"\b(?:M|F)\s*(\d+)$", raw) or re.search(r"[- ](\d+)$", raw)
    num_str = m_num.group(1) if m_num else None

    if not num_str:
        if "RM2" in comp or "RF2" in comp or "DIVISION 2" in comp:
            num_str = "2"
        elif "RM3" in comp or "RF3" in comp or "DIVISION 3" in comp or "DM2" in comp or "DM3" in comp or "PRM" in comp:
            num_str = "3"
        elif "PNM" in comp or "PNF" in comp or "PRE NATIONALE" in comp or "PRÉ NATIONALE" in comp:
            num_str = "1"
        else:
            num_str = "1"

    return f"SENIOR {gender}{num_str}"


def resolve_matches_teams_by_division(matches: list[dict]) -> list[dict]:
    """
    Règle sportive : s'il y a plusieurs équipes dans la même catégorie, l'équipe 1
    est dans la division la plus haute et l'équipe 2 dans la division inférieure.
    """
    if not matches:
        return matches

    category_ranks: dict[str, set[int]] = {}
    parsed_meta = []

    for m in matches:
        initial_team = normalize_scba_team_name(m.get("team", ""), m.get("competition", ""))
        comp = m.get("competition", "") or ""
        poule = m.get("poule", "") or ""
        rank = get_competition_division_rank(comp, poule)

        m_cat = re.search(r"\b(U\d+|SENIOR)\b", initial_team)
        category = m_cat.group(1) if m_cat else "SENIOR"
        gender = "MIXTE" if "MIXTE" in initial_team else ("F" if " F" in initial_team else "M")
        m_num = re.search(r"(\d+)$", initial_team)
        explicit_num = int(m_num.group(1)) if m_num else 1

        effective_tier = rank
        if category.startswith("U") and rank >= 1400:
            effective_tier = 2300 if rank in (2250, 1400) else rank

        group_key = f"{category}_{gender}"
        if effective_tier > 0:
            category_ranks.setdefault(group_key, set()).add(effective_tier)

        parsed_meta.append((category, gender, explicit_num, rank, effective_tier, group_key, comp))

    sorted_tiers_by_group: dict[str, list[int]] = {}
    for group_key, tiers_set in category_ranks.items():
        tiers = sorted(tiers_set, reverse=True)
        has_regional = any(t >= 2000 for t in tiers)
        has_departemental = any(t < 1400 for t in tiers)
        if group_key.startswith("U") and has_regional and has_departemental:
            sorted_tiers_by_group[group_key] = [2000] + [t for t in tiers if t < 1400]
        else:
            sorted_tiers_by_group[group_key] = tiers

    for m, (category, gender, explicit_num, rank, effective_tier, group_key, comp) in zip(matches, parsed_meta):
        sorted_tiers = sorted_tiers_by_group.get(group_key, [])
        resolved_num = explicit_num

        if category.startswith("U"):
            if "COUPE" in comp.upper():
                resolved_num = 1
            elif len(sorted_tiers) >= 2 and effective_tier > 0:
                lookup_tier = 2000 if (sorted_tiers[0] == 2000 and effective_tier >= 2000) else effective_tier
                if lookup_tier in sorted_tiers:
                    resolved_num = sorted_tiers.index(lookup_tier) + 1
            elif rank >= 1400:
                resolved_num = 1
        elif len(sorted_tiers) >= 2 and effective_tier > 0:
            if effective_tier in sorted_tiers:
                resolved_num = sorted_tiers.index(effective_tier) + 1

        if category.startswith("U") and gender == "MIXTE":
            m["team"] = f"{category} MIXTE" if resolved_num == 1 else f"{category} MIXTE {resolved_num}"
        else:
            m["team"] = f"{category} {gender}{resolved_num}"
        m["teamLogo"] = SCBA_LOGO_URL

    return matches

def clean_opponent_name(opp_raw: str) -> str:
    """Nettoie le nom de l'adversaire pour un affichage plus lisible"""
    if not opp_raw:
        return "Adversaire Inconnu"

    cleaned = opp_raw.strip()
    cleaned = re.sub(r'^(IE\s*[-]?\s*|CTC\s*[-]?\s*)', '', cleaned, flags=re.IGNORECASE)
    return cleaned.strip()

def get_cached_organisme(client, organisme_id):
    """Récupère l'organisme avec cache mémoire"""
    if not organisme_id:
        return None
    org_id_str = str(organisme_id)
    if org_id_str in ORGANISME_CACHE:
        return ORGANISME_CACHE[org_id_str]
    try:
        org = client.get_organisme(int(org_id_str))
        ORGANISME_CACHE[org_id_str] = org
        return org
    except Exception:
        ORGANISME_CACHE[org_id_str] = None
        return None

def get_club_logo_url(client, organisme_id) -> str | None:
    """Récupère l'URL du logo officiel d'un club via son organisme_id FFBB"""
    if not organisme_id:
        return None
    org_id_str = str(organisme_id)
    if org_id_str in ORGANISME_LOGOS_CACHE:
        return ORGANISME_LOGOS_CACHE[org_id_str]

    org = get_cached_organisme(client, organisme_id)
    if org and getattr(org, 'logo', None):
        logo_id = getattr(org.logo, 'id', None) or org.logo
        if logo_id:
            url = f"/api/v1/assets/{logo_id}"
            ORGANISME_LOGOS_CACHE[org_id_str] = url
            return url

    ORGANISME_LOGOS_CACHE[org_id_str] = None
    return None

def resolve_exact_salle_address(client, salle_id, org_id, default_name="") -> str:
    """
    Résout l'adresse complète officielle de la salle (Nom - Rue, CP Ville)
    via l'organisme hôte et la base des salles FFBB / Meilisearch.
    """
    sid = str(salle_id) if salle_id else ""
    org_key = str(org_id) if org_id else ""
    cache_key = f"{sid}_{org_key}"

    if cache_key in SALLE_CACHE:
        return SALLE_CACHE[cache_key]

    org = get_cached_organisme(client, org_id) if org_id else None

    # 1. Vérifier si la salle principale de l'organisme hôte correspond
    if org and getattr(org, 'salle', None):
        o_salle = org.salle
        o_sid = str(getattr(o_salle, 'id', ''))
        if o_sid == sid or not sid:
            nom = getattr(o_salle, 'libelle', '') or default_name
            adr = getattr(o_salle, 'adresse', '') or ""
            commune = getattr(o_salle, 'commune', None)
            cp = getattr(commune, 'codePostal', '') if commune else ""
            v = getattr(commune, 'libelle', '') if commune else ""
            parts = [adr, f"{cp} {v}".strip()]
            full_addr = ", ".join([p for p in parts if p])
            full = f"{nom} - {full_addr}" if nom and full_addr else (nom or full_addr)
            if full:
                SALLE_CACHE[cache_key] = full
                return full

    # 2. Résolution de la salle spécifique + recherche de la commune via Meilisearch
    if sid:
        try:
            salle = client.get_salle(sid)
            if salle:
                nom = getattr(salle, 'libelle', '') or default_name
                adr = getattr(salle, 'adresse', '') or ""

                cp, v = "", ""
                try:
                    # Recherche par nom seul (plus fiable que nom+ville organisme)
                    res = client.search_salles(nom)
                    if res and res.hits:
                        # Chercher le hit avec le bon ID
                        matched_hit = None
                        for hit in res.hits:
                            if str(getattr(hit, 'id', '')) == sid:
                                matched_hit = hit
                                break
                        if not matched_hit:
                            matched_hit = res.hits[0]
                        commune = getattr(matched_hit, 'commune', None)
                        if commune:
                            cp = getattr(commune, 'code_postal', '') or ""
                            v = getattr(commune, 'libelle', '') or ""
                except Exception:
                    pass

                parts = [adr, f"{cp} {v}".strip()]
                full_addr = ", ".join([p for p in parts if p])
                full = f"{nom} - {full_addr}" if nom and full_addr else (nom or full_addr)
                if full:
                    SALLE_CACHE[cache_key] = full
                    return full
        except Exception:
            pass

    return default_name or "Lieu à confirmer"

def build_default_roles(team_name: str):
    """Génère la structure des rôles bénévoles attendue par Firestore"""
    is_senior = "SENIOR" in team_name.upper()
    roles = []
    role_id = 1
    for r in DEFAULT_ROLES_BASE:
        if r["name"] == "Goûter" and is_senior:
            continue
        roles.append({
            "id": str(role_id),
            "name": r["name"],
            "capacity": r["capacity"],  # 0 = illimité (convention app SCBA)
            "volunteers": [],
        })
        role_id += 1
    return roles

def fetch_all_scba_matches(client, include_past=False):
    """Parcourt les engagements et poules du SCBA pour extraire l'ensemble des rencontres détaillées"""
    print("🔍 Récupération des engagements SCBA depuis l'API FFBB...", file=sys.stderr)
    org = client.get_organisme(SCBA_ORGANISME_ID)
    engagements = getattr(org, 'engagements', []) or []
    print(f"✅ {len(engagements)} engagements trouvés pour le club.", file=sys.stderr)

    today_iso = datetime.now().strftime("%Y-%m-%d")
    candidate_matches = []
    seen_match_ids = set()

    for eng in engagements:
        poule_obj = getattr(eng, 'idPoule', None)
        comp_obj = getattr(eng, 'idCompetition', None)

        poule_id = getattr(poule_obj, 'id', None) or (str(poule_obj) if poule_obj else None)
        comp_nom = getattr(comp_obj, 'nom', '') or ''

        if not poule_id:
            continue

        try:
            poule = client.get_poule(int(poule_id))
            rencontres = getattr(poule, 'rencontres', []) or []
            print(f"  • Poule {poule_id} ({comp_nom}) : {len(rencontres)} rencontres", file=sys.stderr)

            for m in rencontres:
                m_id = str(getattr(m, 'id', ''))
                if m_id in seen_match_ids:
                    continue

                # Ignorer les matchs déjà passés
                date_raw = str(getattr(m, 'date_rencontre', '') or getattr(m, 'date', '') or '')
                if not include_past and date_raw and len(date_raw) >= 10 and date_raw[:10] < today_iso:
                    continue

                nom_eq1 = getattr(m, 'nomEquipe1', '') or ''
                nom_eq2 = getattr(m, 'nomEquipe2', '') or ''
                id_org1 = str(getattr(m, 'idOrganismeEquipe1', ''))
                id_org2 = str(getattr(m, 'idOrganismeEquipe2', ''))

                is_scba_1 = id_org1 == str(SCBA_ORGANISME_ID) or "STADE CLERMONTOIS" in nom_eq1.upper() or "SCBA" in nom_eq1.upper()
                is_scba_2 = id_org2 == str(SCBA_ORGANISME_ID) or "STADE CLERMONTOIS" in nom_eq2.upper() or "SCBA" in nom_eq2.upper()

                if not (is_scba_1 or is_scba_2):
                    continue

                seen_match_ids.add(m_id)
                candidate_matches.append((m_id, comp_nom, is_scba_1, is_scba_2))
        except Exception as e:
            print(f"⚠️ Erreur lors de la lecture de la poule {poule_id}: {e}", file=sys.stderr)

    # Récupération détaillée séquentielle avec jitter (1.2s à 2.8s) anti-BunnyCDN
    import random
    import time

    def fetch_full_rencontre(item):
        m_id, comp_nom, is_scba_1, is_scba_2 = item
        try:
            full_r = client.get_rencontre(m_id)
            return {
                "raw_match": full_r,
                "comp_nom": comp_nom,
                "is_scba_1": is_scba_1,
                "is_scba_2": is_scba_2,
            }
        except Exception:
            return None

    results = []
    for idx, item in enumerate(candidate_matches):
        if idx > 0:
            time.sleep(random.uniform(1.2, 2.8))
        res = fetch_full_rencontre(item)
        if res is not None:
            results.append(res)

    return results

def process_match(client, item):
    """Transforme une rencontre FFBB brute en objet Game prêt pour Firestore"""
    m = item["raw_match"]
    comp_nom = item["comp_nom"]
    is_home = item["is_scba_1"]

    nom_eq1 = getattr(m, 'nomEquipe1', '') or ''
    nom_eq2 = getattr(m, 'nomEquipe2', '') or ''
    id_org1 = getattr(m, 'idOrganismeEquipe1', None)
    id_org2 = getattr(m, 'idOrganismeEquipe2', None)
    ffbb_id = str(getattr(m, 'id', ''))

    # Date et Heure
    date_str = getattr(m, 'date', '') or ''
    date_rencontre = getattr(m, 'date_rencontre', '') or ''
    horaire = getattr(m, 'horaire', '') or ''

    # Extraction ISO date
    date_iso = ""
    if date_str and re.match(r'^\d{4}-\d{2}-\d{2}', date_str):
        date_iso = date_str[:10]
    elif date_rencontre and re.match(r'^\d{4}-\d{2}-\d{2}', str(date_rencontre)):
        date_iso = str(date_rencontre)[:10]

    # Extraction Time
    time_str = "15:00"
    if horaire:
        h_clean = str(horaire).replace('h', '').replace('H', '').replace(':', '').strip()
        if len(h_clean) == 4:
            time_str = f"{h_clean[:2]}:{h_clean[2:]}"
        elif len(h_clean) == 2:
            time_str = f"{h_clean}:00"
    elif date_rencontre and " " in str(date_rencontre):
        time_part = str(date_rencontre).split(" ")[1][:5]
        if ":" in time_part:
            time_str = time_part

    # Date formatée en français
    formatted_date = ""
    if date_iso:
        try:
            dt = datetime.strptime(date_iso, "%Y-%m-%d")
            formatted_date = format_french_date(dt)
        except Exception:
            formatted_date = date_iso

    # Identification Equipes & Adversaire
    if is_home:
        scba_team = normalize_scba_team_name(nom_eq1, comp_nom)
        opponent = clean_opponent_name(nom_eq2)
        opp_org_id = id_org2
    else:
        scba_team = normalize_scba_team_name(nom_eq2, comp_nom)
        opponent = clean_opponent_name(nom_eq1)
        opp_org_id = id_org1

    # Logos
    team_logo = SCBA_LOGO_URL
    opp_logo = get_club_logo_url(client, opp_org_id)

    # Salle & Lieu
    salle_id = getattr(m, 'salle', None)
    if is_home:
        location = resolve_exact_salle_address(
            client,
            salle_id=salle_id,
            org_id=SCBA_ORGANISME_ID,
            default_name="Maison des Sports, Place des Bughes, 63000 Clermont-Ferrand"
        )
    else:
        location = resolve_exact_salle_address(
            client,
            salle_id=salle_id,
            org_id=opp_org_id,
            default_name=f"Extérieur ({opponent})"
        )

    game_data = {
        "ffbbMatchId": ffbb_id,
        "team": scba_team,
        "opponent": opponent,
        "date": formatted_date,
        "dateISO": date_iso,
        "time": time_str,
        "location": location,
        "isHome": is_home,
        "competition": comp_nom,
        "teamLogo": team_logo,
    }

    if opp_logo:
        game_data["opponentLogo"] = opp_logo

    return game_data

def is_cup_competition(comp_name: str = "") -> bool:
    comp = normalize_string(comp_name).upper()
    return any(k in comp for k in ("COUPE", "TROPHEE", "CHALLENGE"))


def _strip_ie_prefix(name: str) -> str:
    return re.sub(r"^ie\s*-\s*", "", normalize_string(name)).strip()


def _extract_asset_uuid(logo_url: str | None) -> str | None:
    if not logo_url:
        return None
    m = re.search(r"/api/v1/assets/([0-9a-f-]{36})", str(logo_url).strip(), re.IGNORECASE)
    return m.group(1).lower() if m else None


def split_team_name_and_number(name: str) -> tuple[str, str | None]:
    raw = (name or "").strip()
    m = re.match(r"^(.*?)\s*-\s*(\d+)$", raw)
    if m:
        return _strip_ie_prefix(m.group(1)), m.group(2)
    return _strip_ie_prefix(raw), None


def _row_team_number(row: dict) -> str:
    eng = row.get("id_engagement") or {}
    num = eng.get("numero_equipe") or eng.get("numero_equ")
    if num is None or str(num).strip() == "":
        return "1"
    return str(num).strip()


def find_rank_in_classement(
    classement: list[dict],
    *,
    org_id: str | None = None,
    team_name: str = "",
    logo_url: str | None = None,
    numero_equipe: int | str | None = None,
) -> int | None:
    if not classement:
        return None

    active_rows = [r for r in classement if not r.get("hors_classement")]
    if not active_rows:
        return None

    target_num = str(numero_equipe).strip() if numero_equipe not in (None, "") else None
    base_name, extracted_num = split_team_name_and_number(team_name)
    if target_num is None and extracted_num is not None:
        target_num = extracted_num
    candidates: list[dict] = []

    if org_id not in (None, ""):
        org_id_str = str(org_id).strip()
        candidates = [r for r in active_rows if str(r.get("organisme_id") or "").strip() == org_id_str]

    if not candidates and base_name:
        for r in active_rows:
            eng = r.get("id_engagement") or {}
            org_nom = _strip_ie_prefix(r.get("organisme_nom") or "")
            eng_nom = _strip_ie_prefix(eng.get("nom") or "")
            if base_name in (org_nom, eng_nom):
                candidates.append(r)

    if not candidates:
        asset_uuid = _extract_asset_uuid(logo_url)
        if asset_uuid:
            candidates = [
                r for r in active_rows if str(r.get("organisme_logo_id") or "").strip().lower() == asset_uuid
            ]

    if not candidates:
        return None

    chosen = candidates[0]
    if len(candidates) > 1 and target_num is not None:
        exact = [r for r in candidates if _row_team_number(r) == target_num]
        if exact:
            chosen = exact[0]

    pos = chosen.get("position")
    try:
        pos_int = int(pos)
        return pos_int if pos_int > 0 else None
    except (TypeError, ValueError):
        return None


def enrich_matches_with_rankings(games: list[dict], api_url: str, headers: dict) -> int:
    """Enrichit les matchs de championnat avec teamRank et opponentRank via /api/v1/poule/{id}/classement."""
    poule_ids = sorted(
        {
            str(m["pouleId"]).strip()
            for m in games
            if m.get("pouleId") and not is_cup_competition(m.get("competition", ""))
        }
    )
    if not poule_ids:
        return 0

    import httpx

    base = api_url.rstrip("/")
    classement_cache: dict[str, list[dict]] = {}

    with httpx.Client(timeout=10.0, headers=headers) as http_client:
        for pid in poule_ids:
            try:
                resp = http_client.get(f"{base}/api/v1/poule/{pid}/classement")
                if resp.status_code == 200:
                    payload = resp.json()
                    rows = payload.get("classement")
                    classement_cache[pid] = rows if isinstance(rows, list) else []
                else:
                    print(f"⚠️ Classement poule {pid} HTTP {resp.status_code}, ignoré.", file=sys.stderr)
            except Exception as exc:
                print(f"⚠️ Impossible de récupérer le classement poule {pid} ({exc}), ignoré.", file=sys.stderr)

    enriched = 0
    for m in games:
        pid = str(m.get("pouleId") or "").strip()
        if not pid or is_cup_competition(m.get("competition", "")):
            continue
        rows = classement_cache.get(pid) or []
        if not rows:
            continue

        team_rank = find_rank_in_classement(
            rows,
            org_id=str(SCBA_ORGANISME_ID),
            numero_equipe=m.get("numeroEquipe"),
        )
        opponent_rank = find_rank_in_classement(
            rows,
            org_id=m.get("opponentOrganismeId"),
            team_name=m.get("opponent", ""),
            logo_url=m.get("opponentLogo"),
        )
        if team_rank is not None:
            m["teamRank"] = team_rank
        if opponent_rank is not None:
            m["opponentRank"] = opponent_rank
        if team_rank is not None or opponent_rank is not None:
            enriched += 1

    print(
        f"🏆 Classements FFBB : {enriched}/{len(games)} matchs enrichis ({len(poule_ids)} poules consultées).",
        file=sys.stderr,
    )
    return enriched


def sync_matches_to_firestore(db, games, dry_run=False):
    """Synchronise la liste des matchs dans Firestore sans écraser les bénévoles/covoiturages"""
    print(f"\n📡 Synchronisation de {len(games)} matchs avec Firestore...")

    existing_docs = list(db.collection('matches').stream())
    print(f"📦 {len(existing_docs)} matchs actuellement dans Firestore.")

    existing_by_ffbb_id = {}
    existing_by_key = {}
    existing_by_day_team = {}

    for doc in existing_docs:
        d = doc.to_dict()
        doc_id = doc.id
        if d.get("ffbbMatchId"):
            existing_by_ffbb_id[str(d["ffbbMatchId"])] = (doc_id, d)

        key = (
            d.get("dateISO"),
            normalize_string(d.get("team", "")),
            d.get("isHome"),
            normalize_string(d.get("opponent", "")[:6])
        )
        existing_by_key[key] = (doc_id, d)

        if d.get("dateISO") and d.get("team"):
            day_team_key = (d.get("dateISO"), normalize_string(d.get("team", "")))
            prev = existing_by_day_team.get(day_team_key)
            # Préférer un document avec vrai ffbbMatchId numérique officiel
            if prev is None or (
                not str(prev[1].get("ffbbMatchId") or "").isdigit()
                and str(d.get("ffbbMatchId") or "").isdigit()
            ):
                existing_by_day_team[day_team_key] = (doc_id, d)

    created_count = 0
    updated_count = 0
    unchanged_count = 0

    for g in games:
        ffbb_id = g.get("ffbbMatchId")
        key = (
            g.get("dateISO"),
            normalize_string(g.get("team", "")),
            g.get("isHome"),
            normalize_string(g.get("opponent", "")[:6])
        )
        day_team_key = (
            (g.get("dateISO"), normalize_string(g.get("team", "")))
            if g.get("dateISO") and g.get("team")
            else None
        )

        # Une même équipe ne joue jamais deux matchs le même jour :
        # on déduplique par ffbbMatchId, puis par clé match, puis par (dateISO, team).
        matched_doc = (
            existing_by_ffbb_id.get(ffbb_id)
            or existing_by_key.get(key)
            or (existing_by_day_team.get(day_team_key) if day_team_key else None)
        )

        if matched_doc:
            doc_id, existing_data = matched_doc
            old_ffbb_id = str(existing_data.get("ffbbMatchId") or "").strip()
            new_ffbb_id = str(ffbb_id or "").strip()
            incoming_is_synthetic = new_ffbb_id.startswith(("sc_", "sr_"))
            existing_is_official_num = old_ffbb_id.isdigit()

            update_payload = {
                "team": g["team"],
                "date": g["date"],
                "dateISO": g["dateISO"],
                "time": g["time"],
                "competition": g["competition"],
                "teamLogo": g["teamLogo"],
            }
            # Ne jamais écraser une adresse officielle FFBB déjà renseignée par Score'n'co
            if not (
                existing_is_official_num
                and new_ffbb_id.startswith("sc_")
                and str(existing_data.get("location") or "").strip()
            ):
                update_payload["location"] = g["location"]
            # Ne jamais écraser un vrai ID numérique FFBB par un ID synthétique sc_/sr_
            if not (existing_is_official_num and incoming_is_synthetic):
                update_payload["ffbbMatchId"] = new_ffbb_id
            # Ne jamais écraser le nom officiel FFBB par un libellé Score'n'co tronqué
            if not (existing_is_official_num and new_ffbb_id.startswith("sc_")):
                update_payload["opponent"] = g["opponent"]
            # Ne jamais écraser un logo local FFBB (/api/v1/assets/...) par un logo Score'n'co
            old_logo = str(existing_data.get("opponentLogo") or "").strip()
            new_logo = str(g.get("opponentLogo") or "").strip()
            if new_logo and not (
                old_logo.startswith("/api/v1/assets/")
                and new_logo.startswith("https://media.scorenco.com/")
            ):
                update_payload["opponentLogo"] = new_logo
            # Mettre à jour les classements uniquement si l'API fournit une valeur valide
            if g.get("teamRank") is not None:
                update_payload["teamRank"] = g["teamRank"]
            if g.get("opponentRank") is not None:
                update_payload["opponentRank"] = g["opponentRank"]

            # Détection intelligente du delta : on ne met à jour que les champs réellement modifiés
            changed_fields = {}
            for k, v in update_payload.items():
                if v is None:
                    continue
                old_val = existing_data.get(k)
                old_str = str(old_val).strip() if old_val is not None else ""
                new_str = str(v).strip()
                if old_str != new_str:
                    changed_fields[k] = v

            if changed_fields:
                if not dry_run:
                    db.collection('matches').document(doc_id).update(changed_fields)
                diff_summary = ", ".join([f"{k}: '{existing_data.get(k)}' -> '{v}'" for k, v in changed_fields.items()])
                print(f"  🔄 [UPDATE] {g['team']} vs {g['opponent']} ({g['dateISO']}) -> ID: {doc_id} | Modifié: {diff_summary}")
                updated_count += 1
            else:
                unchanged_count += 1
        else:
            new_match_data = {
                **g,
                "roles": build_default_roles(g["team"]) if g["isHome"] else [],
                "carpool": [] if not g["isHome"] else [],
            }
            if not dry_run:
                new_ref = db.collection('matches').add(new_match_data)
                new_id = new_ref[1].id
                print(f"  ✨ [NEW] {g['team']} vs {g['opponent']} ({g['dateISO']} {g['time']}) -> ID: {new_id}")
            else:
                new_id = "dry-run"
                print(f"  ✨ [NEW - DRY RUN] {g['team']} vs {g['opponent']} ({g['dateISO']} {g['time']})")
            if day_team_key:
                existing_by_day_team[day_team_key] = (new_id, new_match_data)
            created_count += 1

    print("\n" + "="*50)
    print(f"📊 BILAN SYNCHRONISATION {'(MODE SIMULATION - DRY RUN)' if dry_run else ''}:")
    print(f"  • Nouveaux matchs créés : {created_count}")
    print(f"  • Matchs mis à jour     : {updated_count}")
    print(f"  • Matchs inchangés      : {unchanged_count}")
    print("="*50 + "\n")

def main():
    parser = argparse.ArgumentParser(description="Synchronisation 1-clic FFBB -> SCBA Bénévolat")
    parser.add_argument("--dry-run", action="store_true", help="Prévisualiser sans écrire dans Firebase")
    parser.add_argument("--team", type=str, default=None, help="Filtrer sur une équipe (ex: 'SENIOR M1')")
    parser.add_argument("--include-past", action="store_true", help="Inclure également les matchs déjà joués/passés")
    parser.add_argument("--api-url", type=str, default=os.getenv("FFBB_API_URL", "https://ffbb-api.desimone.fr"), help="URL de l'API REST FFBB (défaut: https://ffbb-api.desimone.fr)")
    parser.add_argument("--force-sdk", action="store_true", help="Forcer l'utilisation directe du SDK FFBB plutôt que l'API REST")
    args = parser.parse_args()

    print("🚀 Démarrage de l'import automatisé FFBB...")
    db = init_firebase()

    games = []
    today_iso = datetime.now().strftime("%Y-%m-%d")

    # 1. Tentative prioritaire via l'API REST ffbb-api (ultra-rapide, adresses résolues, immunisé contre les blocages Cloudflare de GitHub Actions)
    if not args.force_sdk and args.api_url:
        try:
            endpoint = f"{args.api_url.rstrip('/')}/api/v1/club/{SCBA_ORGANISME_ID}/matches"
            print(f"📡 Récupération des rencontres depuis l'API REST ({endpoint})...", file=sys.stderr)
            import httpx
            import time as _time
            browser_headers = {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
                "Accept": "application/json",
                "Accept-Language": "fr-FR,fr;q=0.9",
                "Referer": "https://scba.desimone.fr/",
            }
            ffbb_api_key = os.getenv("FFBB_API_KEY", "").strip()
            if ffbb_api_key:
                browser_headers["X-API-Key"] = ffbb_api_key
            resp = None
            last_exc: Exception | None = None
            with httpx.Client(timeout=15.0, headers=browser_headers) as http_client:
                for attempt, delay in enumerate((1.0, 3.0, 6.0), start=1):
                    try:
                        resp = http_client.get(endpoint)
                        if resp.status_code == 200 or resp.status_code < 500:
                            break
                        print(f"⚠️ API REST HTTP {resp.status_code} (tentative {attempt}/3)...", file=sys.stderr)
                    except httpx.HTTPError as exc:
                        last_exc = exc
                        print(f"⚠️ Erreur réseau API REST tentative {attempt}/3 ({exc})...", file=sys.stderr)
                    if attempt < 3:
                        _time.sleep(delay)
            if resp is None and last_exc is not None:
                raise last_exc
            if resp is not None and resp.status_code == 200:
                data = resp.json()
                raw_matches = resolve_matches_teams_by_division(data.get("matches", []))
                print(f"✅ {len(raw_matches)} rencontres récupérées depuis l'API REST.", file=sys.stderr)
                for m in raw_matches:
                    date_iso = m.get("dateISO", "")
                    if not args.include_past and date_iso and len(date_iso) >= 10 and date_iso[:10] < today_iso:
                        continue
                    if args.team and args.team.upper() not in m.get("team", "").upper():
                        continue
                    games.append(m)
                enrich_matches_with_rankings(games, args.api_url, browser_headers)
            else:
                status_val = resp.status_code if resp is not None else "inconnu"
                print(f"⚠️ API REST a répondu avec le statut {status_val}, bascule sur le SDK direct...", file=sys.stderr)
        except Exception as e:
            print(f"⚠️ Échec de récupération via l'API REST ({e}), bascule sur le SDK direct...", file=sys.stderr)

    # 2. Fallback sur le SDK FFBB direct si l'API REST n'a rien renvoyé ou en mode force-sdk
    if not games:
        print("🔍 Tentative via le SDK FFBB direct...", file=sys.stderr)
        client = init_ffbb(exit_on_error=False)
        if client:
            raw_items = fetch_all_scba_matches(client, include_past=args.include_past)
            if raw_items:
                print(f"\n⚙️ Traitement de {len(raw_items)} rencontres brutes...", file=sys.stderr)
                all_sdk_games = [process_match(client, item) for item in raw_items]
                all_sdk_games = resolve_matches_teams_by_division(all_sdk_games)
                for g in all_sdk_games:
                    if args.team and args.team.upper() not in g["team"].upper():
                        continue
                    games.append(g)

    if not games:
        print("ℹ️ Aucune rencontre à synchroniser pour le moment.")
        return

    print(f"\n⚙️ {len(games)} rencontres prêtes pour la synchronisation.")
    games.sort(key=lambda x: (x.get("dateISO", ""), x.get("time", "")))
    sync_matches_to_firestore(db, games, dry_run=args.dry_run)

if __name__ == "__main__":
    main()
