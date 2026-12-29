#!/usr/bin/env python3
"""Parse the Istanbul Kent 2026-2027 fee list PDF and output JSON data.

Provenance for scripts/seed-istanbul-kent.ts (program/fee seed data).
Usage (from repo root): python docs/fixtures/parse_pdf.py
"""

import json
import sys
from pathlib import Path

import pdfplumber

# Fix encoding for Windows console
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

FIXTURES_DIR = Path(__file__).resolve().parent
PDF_PATH = FIXTURES_DIR / "istanbul-kent-2026-2027-fees.pdf"
OUTPUT_PATH = FIXTURES_DIR / "istanbul-kent-2026-2027-fees.json"

def main():
    all_text = []
    all_tables = []
    
    with pdfplumber.open(PDF_PATH) as pdf:
        print(f"Total pages: {len(pdf.pages)}")
        
        for i, page in enumerate(pdf.pages):
            text = page.extract_text()
            if text:
                all_text.append(f"--- PAGE {i+1} ---")
                all_text.append(text)
            
            tables = page.extract_tables()
            if tables:
                for t_idx, table in enumerate(tables):
                    all_tables.append({
                        "page": i + 1,
                        "table_index": t_idx,
                        "rows": table
                    })
    
    result = {
        "text": "\n".join(all_text),
        "tables": all_tables
    }
    
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    
    # Also print text to stdout
    print("\n".join(all_text))
    print(f"\nSaved structured data to {OUTPUT_PATH}")

if __name__ == "__main__":
    main()
