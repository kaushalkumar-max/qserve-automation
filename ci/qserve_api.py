"""
Small client for the QArt debug API (same calls as the k6 load-test scripts).
Used to put the test retailer in a known state before a test and to read back
what actually reached the server afterwards.
"""
from __future__ import annotations

import time
import uuid

import requests

BASE_URL = "https://debug.qartsolutions.com/api"
APP_VERSION = 809023
DEVICE_ID = "CI-EMULATOR"
TIMEOUT = 60

# Item used to give "product_deletion" something to delete.
SEED_ITEM = {
    "Option": "BCO_DIGIX B_BLACK",
    "SizeWiseRatios": [{"Size": "8", "Ratio": 3}, {"Size": "10", "Ratio": 3}],
    "OfferMonthWiseSets": [{"OfferMonth": "Sep 26", "Sets": 4}],
}


def _now_ms() -> int:
    return int(time.time() * 1000)


def login(code: str, password: str) -> str:
    r = requests.post(f"{BASE_URL}/Login/Login", timeout=TIMEOUT, json={
        "RetailerCode": code, "Password": password, "DeviceTime": _now_ms(),
        "DeviceId": DEVICE_ID, "AppVersion": APP_VERSION,
    })
    r.raise_for_status()
    sid = r.json().get("SessionId")
    if not sid:
        raise RuntimeError("login returned no SessionId")
    return sid


def logout(code: str) -> None:
    requests.post(f"{BASE_URL}/Login/Logout", params={"retailerCode": code}, timeout=TIMEOUT)


def active_items(code: str) -> list[dict]:
    r = requests.get(f"{BASE_URL}/Login/GetPastOrders", params={"retailerCode": code}, timeout=TIMEOUT)
    r.raise_for_status()
    return [i for i in (r.json().get("PastOrders") or []) if i.get("Deleted") is not True]


def units(item: dict) -> int:
    per_set = sum(int(s.get("Ratio") or 0) for s in item.get("SizeWiseRatios") or [])
    sets = sum(int(m.get("Sets") or 0) for m in item.get("OfferMonthWiseSets") or [])
    return per_set * sets


def summarise(items: list[dict]) -> dict:
    return {
        "items": len(items),
        "units": sum(units(i) for i in items),
        "lines": [{"option": i.get("Option"), "units": units(i)} for i in items],
    }


def snapshot(code: str, password: str) -> dict:
    """Login, read what is on the server for this retailer, logout."""
    login(code, password)
    try:
        return summarise(active_items(code))
    finally:
        logout(code)


def clear(code: str, password: str) -> int:
    """Delete everything active for this retailer. Returns how many lines were removed."""
    login(code, password)
    try:
        items = active_items(code)
        if items:
            payload = [{
                "Guid": i.get("Guid"), "RetailerCode": i.get("RetailerCode") or code,
                "SessionId": i.get("SessionId"), "DeviceTime": _now_ms(),
                "Option": i.get("Option"), "SizeWiseRatios": i.get("SizeWiseRatios"),
                "OfferMonthWiseSets": i.get("OfferMonthWiseSets"),
                "Rating": i.get("Rating"), "Remark": i.get("Remark"), "Deleted": True,
            } for i in items]
            requests.post(f"{BASE_URL}/Order/Save", json=payload, timeout=TIMEOUT).raise_for_status()
        return len(items)
    finally:
        logout(code)


def seed(code: str, password: str) -> None:
    """Book one known item so there is something in the cart."""
    sid = login(code, password)
    try:
        payload = [{
            "Guid": str(uuid.uuid4()), "RetailerCode": code, "SessionId": sid,
            "DeviceTime": _now_ms(), "Rating": None, "Remark": None, "Deleted": False,
            **SEED_ITEM,
        }]
        requests.post(f"{BASE_URL}/Order/Save", json=payload, timeout=TIMEOUT).raise_for_status()
    finally:
        logout(code)
