# ═══════════════════════════════════════════════════════════
# MediPulse — main.py
# FastAPI backend — queries free medical databases
#
# Databases:
#   1. OpenFDA      — adverse events, drug labels
#   2. RxNorm       — drug interactions, related drugs
#   3. MedlinePlus  — health articles, treatment info
#   4. DailyMed     — full prescribing info
#   5. MoHFW (India) — guidelines / schedule / alerts
#
# Run:  python -m uvicorn main:app --reload --port 8000
# Docs: http://localhost:8000/docs
# ═══════════════════════════════════════════════════════════

import asyncio
import os
import httpx
from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
import logging
from dotenv import load_dotenv
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from io import BytesIO
import base64

# Load environment variables from .env file
load_dotenv()

# ── API Keys (loaded securely from .env) ────────────────
GROQ_API_KEY    = os.getenv("GROQ_API_KEY", "")
OPENFDA_API_KEY = os.getenv("OPENFDA_API_KEY", "")  # Optional, increases rate limits

# ── Email Configuration ──────────────────────────────────
EMAIL_ADDRESS = os.getenv("EMAIL_ADDRESS", "thebeginner052006@gmail.com")
EMAIL_PASSWORD = os.getenv("EMAIL_PASSWORD", "")  # App-specific password for Gmail
SMTP_SERVER = "smtp.gmail.com"
SMTP_PORT = 587

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("medipulse")


# ── Query Normalization ──────────────────────────────────
# Keep this intentionally small and conservative.
# Used to avoid ambiguous short queries being misclassified or misresolved.
DRUG_ALIASES = {
    "ors": "oral rehydration salts",
    "oral rehydration solution": "oral rehydration salts",
}


def normalize_query(query: str) -> str:
    q = (query or "").strip()
    return DRUG_ALIASES.get(q.lower(), q)

app = FastAPI(
    title="MediPulse API",
    description="Multi-database treatment intelligence — OpenFDA, RxNorm, MedlinePlus, DailyMed + Groq AI fallback",
    version="2.1.0"
)

# Allow frontend (Live Server) to call this backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Request/Response Models ──────────────────────────────
class AnalyzeRequest(BaseModel):
    drug: str

class AnalyzeConditionRequest(BaseModel):
    condition: str

class CompareRequest(BaseModel):
    drug_a: str
    drug_b: str

class TranslateRequest(BaseModel):
    texts: list[str]
    target_lang: str

class ContactRequest(BaseModel):
    name: str
    email: str
    subject: str
    message: str

class FeedbackRequest(BaseModel):
    name: Optional[str] = None
    email: str
    feedbackType: str
    rating: int
    feedback: str

# ── HTTP Client ──────────────────────────────────────────
TIMEOUT = httpx.Timeout(10.0, connect=5.0)

# ── Email Sending Function ───────────────────────────────
def send_email(to_email: str, subject: str, body: str, sender_name: str = "MediPulse User") -> bool:
    """Send an email using Gmail SMTP."""
    if not EMAIL_PASSWORD:
        logger.warning("Email password not configured in .env file")
        return False
    
    try:
        msg = MIMEMultipart()
        msg["From"] = EMAIL_ADDRESS
        msg["To"] = EMAIL_ADDRESS
        msg["Subject"] = f"[MediPulse Contact] {subject}"
        
        # Create email body with user info
        email_body = f"""
New message from MediPulse Contact Form:

FROM: {sender_name} ({to_email})
SUBJECT: {subject}

MESSAGE:
{body}

---
This email was sent from the MediPulse medical intelligence platform.
https://medipulse.com
        """
        
        msg.attach(MIMEText(email_body, "plain"))
        
        # Connect to Gmail SMTP and send
        with smtplib.SMTP(SMTP_SERVER, SMTP_PORT) as server:
            server.starttls()
            server.login(EMAIL_ADDRESS, EMAIL_PASSWORD)
            server.send_message(msg)
        
        logger.info(f"Email sent successfully from {to_email}")
        return True
    except Exception as e:
        logger.error(f"Error sending email: {str(e)}")
        return False


# ═══════════════════════════════════════════════════════════
# DATABASE 1: OpenFDA
# ═══════════════════════════════════════════════════════════

async def fda_adverse_events(client: httpx.AsyncClient, drug: str) -> dict:
    """Get top adverse reaction counts from FDA FAERS database."""
    enc = httpx.URL("").copy_with(params={"q": drug}).params
    urls = [
        f'https://api.fda.gov/drug/event.json?search=patient.drug.openfda.generic_name:"{drug}"&count=patient.reaction.reactionmeddrapt.exact&limit=100',
        f'https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:"{drug}"&count=patient.reaction.reactionmeddrapt.exact&limit=100',
    ]
    for url in urls:
        try:
            r = await client.get(url, timeout=TIMEOUT)
            if r.status_code == 200:
                data = r.json()
                if data.get("results"):
                    return data
        except Exception as e:
            logger.warning(f"FDA adverse events error: {e}")
    return {}


async def fda_adverse_total(client: httpx.AsyncClient, drug: str) -> int:
    """Get total number of adverse event reports for this drug."""
    url = f'https://api.fda.gov/drug/event.json?search=patient.drug.openfda.generic_name:"{drug}"&limit=1'
    try:
        r = await client.get(url, timeout=TIMEOUT)
        if r.status_code == 200:
            return r.json().get("meta", {}).get("results", {}).get("total", 0)
    except Exception as e:
        logger.warning(f"FDA total error: {e}")
    return 0


async def fda_drug_label(client: httpx.AsyncClient, drug: str) -> dict:
    """Get official FDA drug label (warnings, dosage, interactions, etc.)."""
    urls = [
        f'https://api.fda.gov/drug/label.json?search=openfda.generic_name:"{drug}"&limit=1',
        f'https://api.fda.gov/drug/label.json?search=openfda.brand_name:"{drug}"&limit=1',
    ]
    for url in urls:
        try:
            r = await client.get(url, timeout=TIMEOUT)
            if r.status_code == 200:
                data = r.json()
                if data.get("results"):
                    return data
        except Exception as e:
            logger.warning(f"FDA label error: {e}")
    return {}


# ═══════════════════════════════════════════════════════════
# DATABASE 2: RxNorm (NIH)
# ═══════════════════════════════════════════════════════════

async def rxnorm_get_cui(client: httpx.AsyncClient, drug: str) -> Optional[str]:
    """Get RxCUI (RxNorm Concept Unique Identifier) for a drug."""
    url = f"https://rxnav.nlm.nih.gov/REST/rxcui.json?name={drug}&search=1"
    try:
        r = await client.get(url, timeout=TIMEOUT)
        if r.status_code == 200:
            data = r.json()
            ids = data.get("idGroup", {}).get("rxnormId", [])
            return ids[0] if ids else None
    except Exception as e:
        logger.warning(f"RxNorm CUI error: {e}")
    return None


async def rxnorm_interactions(client: httpx.AsyncClient, rxcui: str) -> dict:
    """Get drug-drug interactions for a given RxCUI."""
    if not rxcui:
        return {}
    url = f"https://rxnav.nlm.nih.gov/REST/interaction/interaction.json?rxcui={rxcui}"
    try:
        r = await client.get(url, timeout=TIMEOUT)
        if r.status_code == 200:
            return r.json()
    except Exception as e:
        logger.warning(f"RxNorm interactions error: {e}")
    return {}


async def rxnorm_related(client: httpx.AsyncClient, rxcui: str) -> dict:
    """Get related drugs (same drug class)."""
    if not rxcui:
        return {}
    url = f"https://rxnav.nlm.nih.gov/REST/rxcui/{rxcui}/related.json?tty=BN+IN"
    try:
        r = await client.get(url, timeout=TIMEOUT)
        if r.status_code == 200:
            return r.json()
    except Exception as e:
        logger.warning(f"RxNorm related error: {e}")
    return {}


# ═══════════════════════════════════════════════════════════
# DATABASE 3: MedlinePlus (NIH)
# ═══════════════════════════════════════════════════════════

async def medlineplus_topic(client: httpx.AsyncClient, drug: str) -> dict:
    """Get MedlinePlus health topic articles for a drug/condition."""
    url = (
        f"https://connect.medlineplus.gov/application"
        f"?mainSearchCriteria.v.cs=2.16.840.1.113883.6.88"
        f"&mainSearchCriteria.v.dn={drug}"
        f"&knowledgeResponseType=application/json"
    )
    try:
        r = await client.get(url, timeout=TIMEOUT)
        if r.status_code == 200:
            return r.json()
    except Exception as e:
        logger.warning(f"MedlinePlus error: {e}")
    return {}


# ═══════════════════════════════════════════════════════════
# DATABASE 4: DailyMed (NIH)
# ═══════════════════════════════════════════════════════════

async def dailymed_search(client: httpx.AsyncClient, drug: str) -> dict:
    """Search DailyMed for official prescribing information."""
    url = f"https://dailymed.nlm.nih.gov/dailymed/services/v2/drugnames.json?drug_name={drug}&pagesize=5"
    try:
        r = await client.get(url, timeout=TIMEOUT)
        if r.status_code == 200:
            return r.json()
    except Exception as e:
        logger.warning(f"DailyMed error: {e}")
    return {}


"""Wikipedia integration removed.

Wikipedia was previously used as a fallback overview source, but it can return
ambiguous or incorrect matches for short/abbreviated queries (e.g. "ORS").
To avoid confusing results, the backend no longer queries or returns Wikipedia
data.
"""


# ═══════════════════════════════════════════════════════════
# DATA PROCESSING
# ═══════════════════════════════════════════════════════════

SEVERE_TERMS = ["death","cardiac","anaphylaxis","stroke","seizure","liver failure",
                "renal failure","respiratory","haemorrhage","suicide","coma","overdose"]
MODERATE_TERMS = ["nausea","vomiting","diarrhoea","headache","dizziness","fatigue",
                  "rash","pain","insomnia","anxiety","nausea","diarrhea"]

def classify_severity(name: str) -> str:
    n = name.lower()
    if any(t in n for t in SEVERE_TERMS):   return "high"
    if any(t in n for t in MODERATE_TERMS): return "med"
    return "low"


MOHFW_DB = {
    "metformin": {"nlem": True, "schedule": "Schedule H", "alert": "NLEM 2022 approved for Type 2 Diabetes management. Use strictly under physician guidance."},
    "ibuprofen": {"nlem": True, "schedule": "Schedule H", "alert": "NLEM 2022 included. Monitor for GI bleeding risk in Indian population."},
    "aspirin": {"nlem": True, "schedule": "Schedule H", "alert": "NLEM 2022 included for antiplatelet and analgesic use."},
    "atorvastatin": {"nlem": True, "schedule": "Schedule H", "alert": "NLEM 2022 included for primary and secondary prevention of CV events."},
    "amoxicillin": {"nlem": True, "schedule": "Schedule H1", "alert": "Schedule H1 drug. Do not self-medicate due to rising antimicrobial resistance (AMR) in India."},
    "paracetamol": {"nlem": True, "schedule": "Schedule H", "alert": "NLEM 2022 included. Do not exceed 4000mg/day to prevent hepatotoxicity."}
}

CONDITION_DB = {
    "diabetes": {
        "medicines": ["Metformin", "Glimepiride", "Sitagliptin", "Insulin"],
        "cost_estimate": "₹500 - ₹2,500 per month depending on oral meds vs insulin.",
        "timeline": [
            {"week": "Month 1", "desc": "Initial glycemic control. Possible GI side effects from Metformin."},
            {"week": "Month 3", "desc": "HbA1c target reached. Diet and lifestyle modifications show effect."},
            {"week": "Yearly", "desc": "Monitor for neuropathy, retinopathy, and nephropathy."}
        ],
        "complications": "If untreated, high blood sugar can cause severe nerve damage, kidney failure (Diabetic Nephropathy), vision loss (Diabetic Retinopathy), and increased risk of cardiovascular diseases.",
        "mohfw_guidelines": "NPCDCS guidelines recommend population-based screening for >30 years, promoting healthy lifestyle, and free dispensing of Metformin at AB-HWCs (Health and Wellness Centres)."
    },
    "hypertension": {
        "medicines": ["Amlodipine", "Losartan", "Lisinopril", "Hydrochlorothiazide"],
        "cost_estimate": "₹200 - ₹1,000 per month.",
        "timeline": [
            {"week": "Week 1-2", "desc": "BP levels start normalizing. Mild dizziness may occur initially."},
            {"week": "Month 1", "desc": "Stable target BP. Adjust dosage if necessary."},
            {"week": "Lifelong", "desc": "Avoid sudden discontinuation. Regular BP monitoring required."}
        ],
        "complications": "Severe untreated hypertension significantly increases the risk of stroke, heart attack, heart failure, and aneurysms. It is often a 'silent killer' with no symptoms until an emergency.",
        "mohfw_guidelines": "India Hypertension Control Initiative (IHCI) enforces standard treatment protocols, opportunistic screening, and free blood pressure medicines at local PHCs."
    },
    "asthma": {
         "medicines": ["Salbutamol", "Budesonide", "Formoterol", "Montelukast"],
         "cost_estimate": "₹800 - ₹2,000 per month (inhalers & pills).",
         "timeline": [
            {"week": "Immediate", "desc": "Reliever inhaler (Salbutamol) opens airways within minutes."},
            {"week": "Week 1-2", "desc": "Controller inhalers reduce chronic inflammation."},
            {"week": "Ongoing", "desc": "Trigger avoidance is crucial. Adjust medication based on seasons."}
         ],
         "complications": "Chronic airway remodeling, frequent severe asthma attacks requiring hospitalization, sleep disturbances, and ultimately respiratory failure in acute severe episodes.",
            "mohfw_guidelines": "National Health Mission includes asthma under NCD management. Emphasis on using pressurized metered-dose inhalers (pMDIs) with spacers over oral formulations."
    },
    "malaria": {
         "medicines": ["Artemether-Lumefantrine", "Chloroquine", "Primaquine"],
         "cost_estimate": "₹50 - ₹400 for a full treatment course.",
         "timeline": [
            {"week": "Day 1-2", "desc": "Fever peaks reduce as parasite clearance begins."},
            {"week": "Day 3-14", "desc": "Complete radical treatment course even if asymptomatic."},
            {"week": "After 2 weeks", "desc": "Full recovery expected if correctly treated and uncomplicated."}
         ],
         "complications": "Cerebral malaria, severe anemia, acute kidney failure, and potentially death. Plasmodium falciparum infections can rapidly progress to severe illness if delayed.",
            "mohfw_guidelines": "National Center for Vector Borne Diseases Control (NCVBDC) mandates ACT (Artemisinin-based Combination Therapy) for P. falciparum, and Chloroquine + 14-day Primaquine for P. vivax."
    }
}

COST_DB = {
    "metformin":    {"brand_usd":45,  "gen_usd":4,   "brand_inr":3740,  "gen_inr":330},
    "ibuprofen":    {"brand_usd":12,  "gen_usd":3,   "brand_inr":1000,  "gen_inr":250},
    "aspirin":      {"brand_usd":8,   "gen_usd":2,   "brand_inr":665,   "gen_inr":166},
    "atorvastatin": {"brand_usd":140, "gen_usd":8,   "brand_inr":11620, "gen_inr":665},
    "amoxicillin":  {"brand_usd":25,  "gen_usd":6,   "brand_inr":2075,  "gen_inr":498},
    "lisinopril":   {"brand_usd":55,  "gen_usd":5,   "brand_inr":4565,  "gen_inr":415},
    "omeprazole":   {"brand_usd":30,  "gen_usd":7,   "brand_inr":2490,  "gen_inr":581},
    "amlodipine":   {"brand_usd":75,  "gen_usd":6,   "brand_inr":6225,  "gen_inr":498},
    "cetirizine":   {"brand_usd":20,  "gen_usd":4,   "brand_inr":1660,  "gen_inr":332},
    "paracetamol":  {"brand_usd":10,  "gen_usd":2,   "brand_inr":830,   "gen_inr":166},
    "losartan":     {"brand_usd":60,  "gen_usd":7,   "brand_inr":4980,  "gen_inr":581},
    "simvastatin":  {"brand_usd":90,  "gen_usd":6,   "brand_inr":7470,  "gen_inr":498},
}

TIMELINE_DB = {
    "antibiotic": [
        {"week": "Day 1–2",    "desc": "Start full course. Symptoms may start improving within 24–48 hours."},
        {"week": "Day 3–5",    "desc": "Noticeable reduction in infection symptoms. Do not stop early."},
        {"week": "Day 7–10",   "desc": "Complete the full prescribed course to prevent antibiotic resistance."},
        {"week": "Week 2",     "desc": "Full recovery expected. Follow up with doctor if symptoms persist."},
    ],
    "diabetes": [
        {"week": "Week 1–2",   "desc": "Starting dose — GI side effects (nausea) may occur as body adjusts."},
        {"week": "Week 4",     "desc": "Blood sugar levels begin stabilizing. Dose may be adjusted by doctor."},
        {"week": "Month 3",    "desc": "A1C checked to assess effectiveness. Lifestyle changes reinforce effect."},
        {"week": "Ongoing",    "desc": "Long-term management. Regular monitoring every 3–6 months."},
    ],
    "pain": [
        {"week": "Within 30 min", "desc": "Pain relief typically begins within 30 minutes of oral dose."},
        {"week": "1–2 hours",     "desc": "Peak effect reached. Maximum pain relief experienced."},
        {"week": "4–6 hours",     "desc": "Effect duration ends — repeat dose as prescribed if needed."},
        {"week": "Long-term use", "desc": "Consult doctor before using more than 10 days. Risk of GI issues."},
    ],
    "cholesterol": [
        {"week": "Week 1–2",   "desc": "Starting medication. Minor muscle aches possible as body adjusts."},
        {"week": "Month 1",    "desc": "Cholesterol levels begin decreasing. Blood test at 4–6 weeks."},
        {"week": "Month 3",    "desc": "Significant LDL reduction typically seen. Dose adjustment possible."},
        {"week": "Long-term",  "desc": "Continued daily use required. Liver function tests every 6–12 months."},
    ],
    "blood_pressure": [
        {"week": "Day 1–7",    "desc": "Blood pressure begins to lower. Dizziness may occur initially."},
        {"week": "Week 2–4",   "desc": "Stabilization phase. BP checked regularly. Dose adjusted if needed."},
        {"week": "Month 2–3",  "desc": "Target blood pressure range maintained with medication."},
        {"week": "Long-term",  "desc": "Lifelong management required. Never stop suddenly without doctor advice."},
    ],
    "default": [
        {"week": "Days 1–7",   "desc": "Initial adjustment period. Minor side effects possible."},
        {"week": "Week 2–4",   "desc": "Therapeutic effect begins. Doctor may adjust dose."},
        {"week": "Month 1–3",  "desc": "Full therapeutic effect typically reached. Follow-up recommended."},
        {"week": "Long-term",  "desc": "Continue as prescribed. Do not stop without consulting your doctor."},
    ],
}

DRUG_TYPE_MAP = {
    "antibiotic":     ["amoxicillin","azithromycin","ciprofloxacin","doxycycline","penicillin","cephalexin","levofloxacin"],
    "diabetes":       ["metformin","glipizide","insulin","sitagliptin","glimepiride","empagliflozin","semaglutide"],
    "pain":           ["ibuprofen","aspirin","paracetamol","naproxen","diclofenac","celecoxib","tramadol"],
    "cholesterol":    ["atorvastatin","simvastatin","rosuvastatin","lovastatin","pravastatin","fluvastatin"],
    "blood_pressure": ["lisinopril","amlodipine","losartan","atenolol","hydrochlorothiazide","ramipril","valsartan"],
}

def get_timeline(drug: str, label: dict) -> list:
    d = drug.lower().strip()
    combined = ((label.get("dosage_and_administration", [""])[0] or "") + " " + (label.get("indications_and_usage", [""])[0] or "")).lower()
    for dtype, drugs in DRUG_TYPE_MAP.items():
        if d in drugs:
            return TIMELINE_DB[dtype]
    if "antibiotic" in combined or "bacterial" in combined:    return TIMELINE_DB["antibiotic"]
    if "diabetes" in combined or "blood glucose" in combined:  return TIMELINE_DB["diabetes"]
    if "pain" in combined or "anti-inflammatory" in combined:  return TIMELINE_DB["pain"]
    if "cholesterol" in combined or "statin" in combined:      return TIMELINE_DB["cholesterol"]
    if "blood pressure" in combined or "hypertension" in combined: return TIMELINE_DB["blood_pressure"]
    return TIMELINE_DB["default"]


def clean_text(text) -> str:
    """Clean HTML tags and normalize whitespace."""
    if not text:
        return ""
    if isinstance(text, list):
        text = text[0] if text else ""
    import re
    text = re.sub(r"<[^>]+>", " ", str(text))
    return re.sub(r"\s+", " ", text).strip()


def process_all_data(drug: str, raw: dict) -> dict:
    """Process all raw API responses into a clean unified structure."""

    # ── FDA Label fields ──────────────────────────────────
    label_results = raw.get("fda_label", {}).get("results", [])
    label = label_results[0] if label_results else {}
    openfda = label.get("openfda", {})

    brand_name   = (openfda.get("brand_name",  [drug.upper()])[0]).upper()
    generic_name = (openfda.get("generic_name", [drug.lower()])[0]).lower()
    manufacturer = openfda.get("manufacturer_name", ["Unknown"])[0]
    rxcui        = raw.get("rxcui") or "N/A"

    purpose           = clean_text(label.get("purpose",                  label.get("indications_and_usage", [""])))
    dosage            = clean_text(label.get("dosage_and_administration", [""]))
    warnings          = clean_text(label.get("warnings",                 label.get("boxed_warning", [""])))
    adverse_text      = clean_text(label.get("adverse_reactions",        [""]))
    contraindications = clean_text(label.get("contraindications",        [""]))
    interactions_text = clean_text(label.get("drug_interactions",        [""]))
    pregnancy         = clean_text(label.get("pregnancy",                [""]))

    # ── FDA Adverse Events ────────────────────────────────
    reactions_raw = raw.get("fda_adverse", {}).get("results", [])
    # Filter reactions to only include those with meaningful report counts (top reactions per drug)
    # This personalizes the display: drugs with fewer significant reactions show fewer, those with many show more
    top_reactions = [
        {
            "name":     r["term"],
            "count":    r["count"],
            "severity": classify_severity(r["term"])
        }
        for r in reactions_raw[:100]  # Show up to 100, or fewer if less exist
    ]

    # ── RxNorm Interactions ───────────────────────────────
    interactions = []
    interaction_groups = raw.get("rxnorm_interactions", {}).get("interactionTypeGroup", [])
    for group in interaction_groups:
        for itype in group.get("interactionType", []):
            for pair in itype.get("interactionPair", []):
                concepts = pair.get("interactionConcept", [])
                drugs_in_pair = [c.get("minConceptItem", {}).get("name", "?") for c in concepts]
                if len(drugs_in_pair) >= 2:
                    interactions.append({
                        "drug1":       drugs_in_pair[0],
                        "drug2":       drugs_in_pair[1],
                        "description": pair.get("description", "Potential interaction"),
                        "severity":    pair.get("severity", "moderate"),
                    })

    # ── Related drugs ─────────────────────────────────────
    related_drugs = []
    for group in raw.get("rxnorm_related", {}).get("relatedGroup", {}).get("conceptGroup", []):
        for prop in group.get("conceptProperties", []):
            name = prop.get("name")
            if name and name not in related_drugs:
                related_drugs.append(name)

    # ── MedlinePlus ───────────────────────────────────────
    medline_entries = raw.get("medlineplus", {}).get("feed", {}).get("entry", [])
    medline_links = [
        {
            "title":   (e.get("title") or {}).get("_value", "MedlinePlus Article") if isinstance(e.get("title"), dict) else str(e.get("title", "Article")),
            "url":     (e.get("link", [{}])[0] or {}).get("href", "#"),
            "summary": clean_text((e.get("summary") or {}).get("_value", "") if isinstance(e.get("summary"), dict) else ""),
        }
        for e in medline_entries[:5]
    ]

    # ── DailyMed ──────────────────────────────────────────
    dailymed_drugs = [
        {"name": d.get("drug_name",""), "setid": d.get("setid","")}
        for d in raw.get("dailymed", {}).get("data", [])[:5]
    ]

    # ── Timeline ──────────────────────────────────────────
    timeline = get_timeline(drug, label)

    # ── Cost data ─────────────────────────────────────────
    cost = COST_DB.get(drug.lower().strip(), {
        "brand_usd": 60, "gen_usd": 12, "brand_inr": 4980, "gen_inr": 996
    })

    # ── Sources loaded flags ──────────────────────────────
    sources_loaded = {
        "fda":         bool(label_results or raw.get("total_events", 0) > 0),
        "rxnorm":      bool(raw.get("rxcui")),
        "medlineplus": bool(medline_entries),
        "dailymed":    bool(dailymed_drugs),
        "mohfw":       bool(drug.lower().strip() in MOHFW_DB),
    }

    mohfw_data = MOHFW_DB.get(drug.lower().strip(), {"nlem": False, "schedule": "Unknown", "alert": "No specific Indian MoHFW alert found."})

    return {
        "type":            "drug",
        "drug":            drug,
        "brand_name":      brand_name,
        "generic_name":    generic_name,
        "manufacturer":    manufacturer,
        "rxcui":           rxcui,
        "total_events":    raw.get("total_events", 0),
        "top_reactions":   top_reactions,
        "interactions":    interactions,
        "related_drugs":   related_drugs[:12],
        "timeline":        timeline,
        "medline_links":   medline_links,
        "dailymed_drugs":  dailymed_drugs,
        "purpose":         purpose,
        "dosage":          dosage,
        "warnings":        warnings,
        "adverse_text":    adverse_text,
        "contraindications": contraindications,
        "interactions_text": interactions_text,
        "pregnancy":       pregnancy,
        "cost":            cost,
        "mohfw_guidelines": mohfw_data,
        "sources_loaded":  sources_loaded,
    }


# ═══════════════════════════════════════════════════════════
# ANALYSIS HELPERS
# ═══════════════════════════════════════════════════════════

async def _get_ai_insight(client: httpx.AsyncClient, query: str, query_type: str = "condition") -> str:
    """
    Gets AI insights using Groq as a fallback when databases return insufficient data.
    Works for both conditions (query_type='condition') and drugs (query_type='drug').
    """
    if not GROQ_API_KEY:
        logger.warning("GROQ_API_KEY not set in .env — skipping AI fallback.")
        return "AI analysis unavailable: API key not configured."

    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json"
    }

    if query_type == "drug":
        prompt = f"""
You are a professional medical assistant. A user searched for the drug or medication: "{query}" but limited data was found in medical databases (OpenFDA, RxNorm, DailyMed, MedlinePlus).

Please provide a concise, evidence-based overview using this format:

**Overview**: [What this drug is, drug class, mechanism of action]
**Common Uses**: [Primary indications / what it treats]
**Typical Dosage**: [General dosing guidance — always advise physician confirmation]
**Side Effects**: [Common and serious adverse effects]
**Warnings & Precautions**: [Key contraindications, drug interactions, special populations]
**Storage**: [How to store it]

Keep it professional, factual, and always remind the user to consult a licensed physician.
"""
    else:
        prompt = f"""
You are a professional medical assistant. Provide a concise but comprehensive overview for the condition: "{query}".
Format your response in plain text with clear headings like:

**Overview**: [Brief description]
**Symptoms**: [Key symptoms]
**Common Treatments**: [Main medications or therapies]
**Lifestyle Advice**: [Diet/Exercise tips]
**When to see a Doctor**: [Red flags]

Keep it professional, evidence-based, and focused on patient-friendly language.
"""

    payload = {
        "model": "llama-3.3-70b-versatile",
        "messages": [
            {"role": "system", "content": "You are a helpful medical intelligence assistant. Always recommend consulting a licensed healthcare professional for personal medical decisions."},
            {"role": "user", "content": prompt}
        ],
        "temperature": 0.2,
        "max_tokens": 1000
    }

    try:
        r = await client.post(url, headers=headers, json=payload, timeout=25.0)
        if r.status_code == 200:
            res_data = r.json()
            return res_data["choices"][0]["message"]["content"].strip()
        else:
            logger.error(f"Groq API Error: {r.status_code} - {r.text}")
    except Exception as e:
        logger.error(f"Groq AI error: {str(e)}")

    return "AI analysis currently unavailable."


def _is_db_result_poor(raw: dict) -> bool:
    """
    Returns True if all databases returned insufficient data for a drug search.
    This triggers the Groq AI fallback.
    """
    has_fda_label    = bool(raw.get("fda_label", {}).get("results"))
    has_fda_adverse  = bool(raw.get("fda_adverse", {}).get("results"))
    has_dailymed     = bool(raw.get("dailymed", {}).get("data"))
    has_medlineplus  = bool(raw.get("medlineplus", {}).get("feed", {}).get("entry"))

    # RxCUI alone isn't meaningful for users — require actual RxNorm content.
    has_rxnorm_int = bool(raw.get("rxnorm_interactions", {}).get("interactionTypeGroup"))
    has_rxnorm_rel = bool(raw.get("rxnorm_related", {}).get("relatedGroup", {}).get("conceptGroup"))
    has_rxnorm_data = has_rxnorm_int or has_rxnorm_rel

    sources_found = sum([has_fda_label, has_fda_adverse, has_rxnorm_data, has_dailymed, has_medlineplus])
    logger.info(
        f"DB sources found: {sources_found}/5 — FDA label={has_fda_label}, adverse={has_fda_adverse}, "
        f"RxNormData={has_rxnorm_data}, DailyMed={has_dailymed}, MedlinePlus={has_medlineplus}"
    )
    return sources_found == 0


async def _perform_unified_analysis(query: str, force_mode: Optional[str] = None) -> dict:
    """Unified analysis logic for drugs and conditions."""
    original_query = (query or "").strip()
    query = original_query
    if force_mode != 'condition':
        query = normalize_query(original_query)
    q_lower = query.lower()
    aliased_to_drug = (query != original_query)
    if aliased_to_drug:
        logger.info(f"Normalized query: '{original_query}' -> '{query}'")
    
    async with httpx.AsyncClient() as client:
        # Step 1: Detect type with light parallel queries
        rxcui_task = rxnorm_get_cui(client, query)
        total_events_task = fda_adverse_total(client, query)

        rxcui, total_events = await asyncio.gather(rxcui_task, total_events_task)
        
        # Decide if it's a condition
        is_cond = False
        if force_mode == 'condition':
            is_cond = True
        elif force_mode == 'drug':
            is_cond = False
        else:
            # Auto-detect
            if aliased_to_drug:
                is_cond = False
            elif q_lower in CONDITION_DB:
                is_cond = True
            elif rxcui is None and total_events == 0:
                is_cond = True
        
        if is_cond:
            # --- CONDITION PIPELINE ---
            hardcoded = CONDITION_DB.get(q_lower)

            medline = await medlineplus_topic(client, query)
            has_medline = bool(medline.get("feed", {}).get("entry", []))

            # Groq only when DBs have nothing useful
            ai_insight = None
            use_groq = (hardcoded is None) and (not has_medline)
            if use_groq:
                ai_insight = await _get_ai_insight(client, query, query_type="condition")

            sources = {
                "fda": False, "rxnorm": False, "medlineplus": bool(medline.get("feed",{}).get("entry",[])), 
                "dailymed": False, "mohfw": bool(hardcoded), "groq": bool(use_groq)
            }

            if hardcoded:
                return {
                    "type": "condition",
                    "name": query.title(),
                    "medicines": hardcoded["medicines"],
                    "cost_estimate": hardcoded["cost_estimate"],
                    "timeline": hardcoded["timeline"],
                    "complications": hardcoded["complications"],
                    "mohfw_guidelines": hardcoded["mohfw_guidelines"],
                    "ai_insight": ai_insight,
                    "medline_links": process_all_data(query, {"medlineplus": medline}).get("medline_links", []), # Hack to use existing processor
                    "sources_loaded": sources
                }
            else:
                return {
                    "type": "condition",
                    "name": query.title(),
                    "medicines": [],
                    "cost_estimate": "Varies significantly by treatment protocol.",
                    "timeline": [{"week": "Ongoing", "desc": "Follow physician's protocol for long-term management."}],
                    "complications": "Consult a specialist for detailed risk assessment.",
                    "mohfw_guidelines": f"Consult standard NHM/MoHFW protocols for {query.title()}.",
                    "ai_insight": ai_insight,
                    "medline_links": process_all_data(query, {"medlineplus": medline}).get("medline_links", []),
                    "sources_loaded": sources
                }

        else:
            # --- DRUG PIPELINE ---
            (
                adverse_events,
                fda_label,
                dailymed,
                medline,
            ) = await asyncio.gather(
                fda_adverse_events(client, query),
                fda_drug_label(client, query),
                dailymed_search(client, query),
                medlineplus_topic(client, query),
                return_exceptions=False,
            )

            # Follow-up (needs rxcui)
            rxnorm_int, rxnorm_rel = await asyncio.gather(
                rxnorm_interactions(client, rxcui),
                rxnorm_related(client, rxcui),
            )

            raw = {
                "fda_adverse":          adverse_events,
                "total_events":         total_events,
                "fda_label":            fda_label,
                "rxcui":                rxcui,
                "rxnorm_interactions":  rxnorm_int,
                "rxnorm_related":       rxnorm_rel,
                "dailymed":             dailymed,
                "medlineplus":          medline,
            }

            # ── Groq AI Fallback for Drugs ─────────────────
            # If ALL 5 databases returned no useful data, ask Groq AI
            groq_drug_insight = None
            if _is_db_result_poor(raw):
                logger.info(f"All databases returned no data for '{query}' — activating Groq AI fallback.")
                groq_drug_insight = await _get_ai_insight(client, query, query_type="drug")

            result = process_all_data(query, raw)

            # Attach Groq insight + mark source as loaded if fallback was used
            if groq_drug_insight:
                # Normalize field name so frontend can display AI consistently.
                result["ai_insight"] = groq_drug_insight
                result["groq_ai_insight"] = groq_drug_insight
                result["groq_fallback_used"] = True
                if "sources_loaded" in result:
                    result["sources_loaded"]["groq"] = True
            else:
                result["ai_insight"] = None
                result["groq_ai_insight"] = None
                result["groq_fallback_used"] = False
                if "sources_loaded" in result:
                    result["sources_loaded"]["groq"] = False

            return result


# ═══════════════════════════════════════════════════════════
# ROUTES
# ═══════════════════════════════════════════════════════════

@app.get("/")
async def root():
    return {
        "name":    "MediPulse API",
        "version": "2.1.0",
        "status":  "running",
        "databases": ["OpenFDA","RxNorm","MedlinePlus","DailyMed","MoHFW","GroqCloud"],
        "endpoints": ["/health", "/analyze", "/analyze-drug", "/analyze-condition", "/compare", "/compare-drug", "/compare-condition", "/translate", "/docs"]
    }


@app.get("/health")
async def health():
    return {"status": "ok", "message": "MediPulse backend is running"}


@app.post("/analyze")
async def analyze(req: AnalyzeRequest):
    logger.info(f"Analyzing (auto): {req.drug}")
    return await _perform_unified_analysis(req.drug)


@app.post("/analyze-drug")
async def analyze_drug(req: AnalyzeRequest):
    logger.info(f"Analyzing (drug forced): {req.drug}")
    return await _perform_unified_analysis(req.drug, force_mode='drug')


@app.post("/analyze-condition")
async def analyze_condition(req: AnalyzeConditionRequest):
    logger.info(f"Analyzing (condition forced): {req.condition}")
    return await _perform_unified_analysis(req.condition, force_mode='condition')


@app.post("/compare")
async def compare(req: CompareRequest):
    a = req.drug_a.strip()
    b = req.drug_b.strip()
    if not a or not b:
        raise HTTPException(status_code=400, detail="Both names are required")
    
    logger.info(f"Comparing: {a} vs {b}")
    
    results = await asyncio.gather(
        _perform_unified_analysis(a),
        _perform_unified_analysis(b)
    )
    
    return {
        "drug_a": results[0],
        "drug_b": results[1]
    }


# ── Contact & Feedback Endpoints ────────────────────────
@app.post("/send-contact")
async def send_contact(req: ContactRequest):
    """Send contact form message via email."""
    if not EMAIL_PASSWORD:
        raise HTTPException(status_code=503, detail="Email service currently unavailable")
    
    success = send_email(
        to_email=req.email,
        subject=req.subject,
        body=req.message,
        sender_name=req.name
    )
    
    if success:
        return {"status": "success", "message": "Your message has been sent successfully"}
    else:
        raise HTTPException(status_code=500, detail="Failed to send email. Please try again later.")


@app.post("/send-feedback")
async def send_feedback(req: FeedbackRequest):
    """Send feedback form message via email."""
    if not EMAIL_PASSWORD:
        raise HTTPException(status_code=503, detail="Email service currently unavailable")
    
    feedback_body = f"""
Type: {req.feedbackType.upper()}
Rating: {req.rating}/5 ⭐
Sender: {req.name or 'Anonymous'}

{req.feedback}
    """
    
    success = send_email(
        to_email=req.email,
        subject=f"Feedback: {req.feedbackType}",
        body=feedback_body,
        sender_name=req.name or "Anonymous User"
    )
    
    if success:
        return {"status": "success", "message": "Thank you for your feedback!"}
    else:
        raise HTTPException(status_code=500, detail="Failed to send feedback. Please try again later.")


# ── Image-Based Medicine Identification ──────────────────

def detect_image_format(image_bytes: bytes) -> str:
    """Detect image format from file magic bytes."""
    if image_bytes.startswith(b'\xFF\xD8\xFF'):
        return 'jpeg'
    elif image_bytes.startswith(b'\x89PNG'):
        return 'png'
    elif image_bytes.startswith(b'GIF8'):
        return 'gif'
    elif image_bytes.startswith(b'RIFF') and b'WEBP' in image_bytes[:12]:
        return 'webp'
    else:
        return 'jpeg'  # Default to jpeg

async def identify_via_groq_vision(image_bytes: bytes) -> Optional[str]:
    """
    Query Groq Vision API to identify medication from pill image.
    Returns the identified medicine name or None if unable to identify.
    """
    if not GROQ_API_KEY:
        logger.warning("GROQ_API_KEY not set - cannot use vision API")
        return None
    
    try:
        # Detect actual image format
        image_format = detect_image_format(image_bytes)
        
        # Convert image to base64
        image_b64 = base64.b64encode(image_bytes).decode('utf-8')
        
        url = "https://api.groq.com/openai/v1/chat/completions"
        headers = {
            "Authorization": f"Bearer {GROQ_API_KEY}",
            "Content-Type": "application/json"
        }
        
        prompt = """You are a professional pharmacist and medical expert.
        
Examine this image of a pill or medication. If it appears to be a medication:
1. Identify the drug name
2. Identify the dosage strength if visible on the pill
3. Describe the shape and color

Return ONLY the medication name and dosage in this exact format:
MEDICINE_NAME DOSAGE_STRENGTH

Example: "Aspirin 500mg" or "Ibuprofen 400mg"

If you cannot identify the medication or the image is not a pill/medicine, respond with:
UNKNOWN

Do not include any other text."""
        
        payload = {
            "model": "llama-3.3-70b-versatile",
            "messages": [
                {"role": "system", "content": "You are a professional pharmacist. Identify medications from images and return results in the specified format."},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/{image_format};base64,{image_b64}"}
                        }
                    ]
                }
            ],
            "temperature": 0.1,
            "max_tokens": 100
        }
        
        async with httpx.AsyncClient() as client:
            r = await client.post(url, headers=headers, json=payload, timeout=30.0)
            if r.status_code == 200:
                res_data = r.json()
                medicine_name = res_data["choices"][0]["message"]["content"].strip()
                
                if medicine_name and medicine_name != "UNKNOWN":
                    logger.info(f"Groq Vision identified: {medicine_name}")
                    return medicine_name
                else:
                    logger.warning(f"Groq Vision returned UNKNOWN for image")
            else:
                logger.error(f"Groq Vision API Error: {r.status_code} - {r.text}")
    except Exception as e:
        logger.error(f"Groq Vision error: {str(e)}", exc_info=True)
    
    return None


@app.post("/identify-medicine")
async def identify_medicine(image: UploadFile = File(...)):
    """
    Identify medication from an uploaded pill/medicine image.
    Uses Groq Vision API for image recognition.
    """
    try:
        # Read image file
        contents = await image.read()
        
        if not contents:
            raise HTTPException(status_code=400, detail="Empty image file")
        
        # Check file size (max 5MB)
        if len(contents) > 5 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Image file too large (max 5MB)")
        
        logger.info(f"Processing image: {image.filename}, size: {len(contents)} bytes")
        
        # Attempt to identify via Groq Vision
        identified_medicine = await identify_via_groq_vision(contents)
        
        if identified_medicine:
            return {
                "success": True,
                "identified_medicine": identified_medicine,
                "method": "Groq Vision",
                "confidence": "high"
            }
        else:
            return {
                "success": False,
                "error": "Unable to identify medication from image. Ensure the image shows a clear view of the pill."
            }
    
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Medicine identification error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error processing image: {str(e)}")


@app.post("/compare-drug")
async def compare_drug(req: CompareRequest):
    a = req.drug_a.strip()
    b = req.drug_b.strip()
    if not a or not b:
        raise HTTPException(status_code=400, detail="Both names are required")

    logger.info(f"Comparing (drug forced): {a} vs {b}")

    results = await asyncio.gather(
        _perform_unified_analysis(a, force_mode='drug'),
        _perform_unified_analysis(b, force_mode='drug')
    )

    return {
        "drug_a": results[0],
        "drug_b": results[1]
    }


@app.post("/compare-condition")
async def compare_condition(req: CompareRequest):
    a = req.drug_a.strip()
    b = req.drug_b.strip()
    if not a or not b:
        raise HTTPException(status_code=400, detail="Both names are required")

    logger.info(f"Comparing (condition forced): {a} vs {b}")

    results = await asyncio.gather(
        _perform_unified_analysis(a, force_mode='condition'),
        _perform_unified_analysis(b, force_mode='condition')
    )

    return {
        "drug_a": results[0],
        "drug_b": results[1]
    }


@app.post("/translate")
async def translate(req: TranslateRequest):
    if not GROQ_API_KEY:
        raise HTTPException(status_code=503, detail="Translation currently unavailable: API key not configured.")
    
    # Map language codes to full language names
    lang_map = {
        "en": "English",
        "hi": "Hindi",
        "es": "Spanish",
        "fr": "French",
        "zh": "Simplified Chinese",
        "ar": "Arabic",
        "pt": "Portuguese",
        "de": "German",
        "ja": "Japanese",
        "ru": "Russian"
    }
    
    lang_name = lang_map.get(req.target_lang.lower(), req.target_lang)
    logger.info(f"Translating {len(req.texts)} items to {lang_name}")
    
    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {GROQ_API_KEY}",
        "Content-Type": "application/json"
    }

    import json
    
    # Optimized prompt for speed and accuracy
    prompt = f"""Translate this JSON array to {lang_name}. Return ONLY the translated JSON array, nothing else.

Strings:
{json.dumps(req.texts)}"""
    
    payload = {
        "model": "llama-3.3-70b-versatile",
        "messages": [
            {"role": "system", "content": "Translate to the target language. Output ONLY a JSON array of translations in the same order. No markdown, no explanation."},
            {"role": "user", "content": prompt}
        ],
        "temperature": 0.05,
        "max_tokens": min(2000, len(req.texts) * 50),  # Limit output tokens based on input size
    }

    async with httpx.AsyncClient() as client:
        try:
            # Increased timeout from 30s to 45s for larger batches
            r = await client.post(url, headers=headers, json=payload, timeout=45.0)
            if r.status_code == 200:
                res_data = r.json()
                content = res_data["choices"][0]["message"]["content"].strip()
                
                # Cleanup potential markdown around json output from LLMs
                if content.startswith("```json"):
                    content = content[7:]
                if content.startswith("```"):
                    content = content[3:]
                if content.endswith("```"):
                    content = content[:-3]
                    
                content = content.strip()
                
                try:
                    translations = json.loads(content)
                    if isinstance(translations, list) and len(translations) == len(req.texts):
                        logger.info(f"Translation OK: {len(translations)} items → {lang_name}")
                        return {"translations": translations}
                    else:
                        logger.error(f"Format mismatch: got {type(translations)}, length {len(translations) if isinstance(translations, list) else 'N/A'} vs expected {len(req.texts)}")
                        raise ValueError("Wrong format or length.")
                except json.JSONDecodeError as e:
                    logger.error(f"JSON parse error. Response start: {content[:200]}")
                    raise HTTPException(status_code=500, detail="Translation output is not valid JSON.")
            else:
                logger.error(f"Groq API Error: {r.status_code} - {r.text}")
                raise HTTPException(status_code=r.status_code, detail="LLM Translation request failed.")
        except httpx.ReadTimeout:
             raise HTTPException(status_code=504, detail="Translation timed out.")
        except Exception as e:
            logger.error(f"Translation logic error: {str(e)}")
            raise HTTPException(status_code=500, detail=str(e))