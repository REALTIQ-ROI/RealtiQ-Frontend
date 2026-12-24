from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[2]

# Reuse the PDF drawing function from the earlier sample generator.
source = (ROOT / "fictional-abuja-listing/generate_sample_titles.py").read_text(encoding="utf-8")
helpers = source.split("\ncommon = ", 1)[0]
scope = {"__file__": str(Path(__file__))}
exec(compile(helpers, "<sample PDF drawing helpers>", "exec"), scope)

documents = [
    {
        "folder": "fictional-ibadan-bungalow",
        "file": "sample-occupancy.pdf",
        "type": "c_of_o",
        "title": "Sample occupancy record",
        "subtitle": "Fictional occupancy record for upload testing",
        "rows": [
            ("Property", "Three-bedroom detached bungalow"),
            ("Address", "12 Palm Court Lane, Bodija"),
            ("Location", "Ibadan, Oyo State"),
            ("Plot area", "650 square metres"),
            ("Internal floor area", "185 square metres"),
            ("Record status", "Fictional example only"),
            ("Holder", "Sample holder (fictional)")
        ]
    },
    {
        "folder": "fictional-port-harcourt-warehouse",
        "file": "sample-survey.pdf",
        "type": "registered_survey",
        "title": "Sample survey record",
        "subtitle": "Fictional survey summary for upload testing",
        "rows": [
            ("Property", "Industrial warehouse"),
            ("Address", "21 Foundry Link Road, Trans Amadi"),
            ("Location", "Port Harcourt, Rivers State"),
            ("Plot area", "3500 square metres"),
            ("Internal floor area", "1800 square metres"),
            ("Survey status", "Unregistered fictional example"),
            ("Use", "Warehouse and loading yard")
        ]
    },
    {
        "folder": "fictional-kaduna-mixed-use",
        "file": "sample-building-plan.pdf",
        "type": "approved_building_plan",
        "title": "Sample building plan summary",
        "subtitle": "Fictional building plan summary for upload testing",
        "rows": [
            ("Property", "Three storey mixed use building"),
            ("Address", "16 Market View Road, Barnawa"),
            ("Location", "Kaduna, Kaduna State"),
            ("Plot area", "360 square metres"),
            ("Internal floor area", "540 square metres"),
            ("Ground floor", "Two retail units"),
            ("Upper floors", "Four residential flats"),
            ("Approval status", "Fictional example only")
        ]
    },
    {
        "folder": "fictional-lagos-penthouse",
        "file": "sample-sublease.pdf",
        "type": "deed_of_sub_lease",
        "title": "Sample sublease record",
        "subtitle": "Fictional sublease record for upload testing",
        "rows": [
            ("Property", "Three-bedroom penthouse"),
            ("Address", "PH1, Crescent View Residences"),
            ("Location", "Lekki Phase 1, Lagos State"),
            ("Internal floor area", "310 square metres"),
            ("Record status", "Fictional example only"),
            ("Parties", "Sample parties (fictional)"),
            ("Execution", "Unsigned sample")
        ]
    }
]

for document in documents:
    folder = ROOT / document["folder"]
    scope["OUT"] = folder
    scope["make_pdf"](document["file"], document["title"], document["subtitle"], document["rows"])
    listing_path = folder / "listing.json"
    listing = json.loads(listing_path.read_text(encoding="utf-8"))
    listing["privateTitleDocuments"] = [{
        "file": document["file"],
        "documentType": document["type"],
        "title": document["title"],
        "accessPolicy": "private"
    }]
    listing["formNotes"]["documents"] = "Fictional sample PDF for upload testing only. It has no legal validity."
    listing_path.write_text(json.dumps(listing, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
