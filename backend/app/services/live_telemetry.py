"""Optional, fault-tolerant live weather and traffic enrichment.

Providers are configured through environment variables:
  - OPENWEATHER_API_KEY or WEATHERAPI_KEY for weather
  - GOOGLE_MAPS_ROUTES_API_KEY or TOMTOM_API_KEY for routing/traffic

When a key is missing or a provider call fails, the service returns a
"fallback" status and never raises to the caller.
"""
from __future__ import annotations

import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from ..config import (
    GOOGLE_MAPS_ROUTES_API_KEY,
    LIVE_TELEMETRY_CACHE_TTL_SECONDS,
    LIVE_TELEMETRY_TIMEOUT_SECONDS,
    OPENWEATHER_API_KEY,
    TOMTOM_API_KEY,
    WEATHERAPI_KEY,
)

_CACHE_LOCK = threading.RLock()
_WEATHER_CACHE: dict[tuple[str, str, int], dict[str, Any]] = {}
_TRAFFIC_CACHE: dict[tuple[str, str, str, int], dict[str, Any]] = {}
_MAX_CACHE_ENTRIES = 512

# Coordinates (latitude, longitude) for Indian freight hubs used by the network.
HUB_COORDINATES: dict[str, tuple[float, float]] = {
    "ahmedabad": (23.0225, 72.5714),
    "bangalore": (12.9716, 77.5946),
    "bengaluru": (12.9716, 77.5946),
    "bhopal": (23.2599, 77.4126),
    "chandigarh": (30.7333, 76.7794),
    "chennai": (13.0827, 80.2707),
    "coimbatore": (11.0168, 76.9558),
    "delhi": (28.6139, 77.2090),
    "delhi ncr": (28.6139, 77.2090),
    "goa": (15.2993, 74.1240),
    "guwahati": (26.1445, 91.7362),
    "gurugram": (28.4595, 77.0266),
    "hubballi": (15.3647, 75.1240),
    "hyderabad": (17.3850, 78.4867),
    "indore": (22.7196, 75.8577),
    "jaipur": (26.9124, 75.7873),
    "kanpur": (26.4499, 80.3319),
    "kochi": (9.9312, 76.2673),
    "cochin": (9.9312, 76.2673),
    "kolkata": (22.5726, 88.3639),
    "lucknow": (26.8467, 80.9462),
    "ludhiana": (30.9010, 75.8573),
    "madurai": (9.9252, 78.1198),
    "mumbai": (19.0760, 72.8777),
    "nagpur": (21.1458, 79.0882),
    "new delhi": (28.6139, 77.2090),
    "noida": (28.5355, 77.3910),
    "panaji": (15.4909, 73.8278),
    "patna": (25.5941, 85.1376),
    "pune": (18.5204, 73.8567),
    "raipur": (21.2514, 81.6296),
    "surat": (21.1702, 72.8311),
    "thiruvananthapuram": (8.5241, 76.9366),
    "vadodara": (22.3072, 73.1812),
    "visakhapatnam": (17.6868, 83.2185),
}


def _split_route(route: str, origin_region: str | None, destination_region: str | None) -> tuple[str, str]:
    if origin_region and destination_region:
        return origin_region.strip(), destination_region.strip()
    text = str(route or "").strip()
    for separator in ("→", "->"):
        if separator in text:
            origin, destination = text.split(separator, 1)
            return origin.strip(), destination.strip()
    return (origin_region or "Unknown origin").strip(), (destination_region or text or "Unknown destination").strip()


def _normalize_city(name: str) -> str:
    text = str(name or "").strip()
    if "," in text:
        text = text.split(",", 1)[0]
    text = " ".join(text.replace("-", " ").split()).lower()
    return text


def _display_city(name: str) -> str:
    text = str(name or "").strip()
    if "," in text:
        text = text.split(",", 1)[0].strip()
    if not text or text.lower() in {"unknown origin", "unknown destination"}:
        return text or "Unknown"
    return text


def _resolve_hub(name: str) -> tuple[str, tuple[float, float] | None]:
    display = _display_city(name)
    key = _normalize_city(name)
    coords = HUB_COORDINATES.get(key)
    if coords is None:
        # Fall back to the first matching hub token for names like "Mumbai Port".
        for hub, hub_coords in HUB_COORDINATES.items():
            if key.startswith(hub) or hub in key.split(" "):
                coords = hub_coords
                break
    return display, coords


def _ttl_bucket() -> int:
    ttl = max(1, int(LIVE_TELEMETRY_CACHE_TTL_SECONDS))
    return int(time.time() // ttl)


def _prune_cache(cache: dict) -> None:
    if len(cache) <= _MAX_CACHE_ENTRIES:
        return
    stale = sorted(cache.keys(), key=lambda key: key[-1])[: len(cache) - _MAX_CACHE_ENTRIES]
    for key in stale:
        cache.pop(key, None)


def _cache_get_or_compute(cache: dict, key: tuple, compute, fallback) -> dict[str, Any]:
    """Return a cached snapshot, computing it (with fallback on error) when missing."""
    with _CACHE_LOCK:
        cached = cache.get(key)
        if cached is not None:
            return dict(cached)
    try:
        snapshot = compute()
    except Exception:
        snapshot = fallback()
    with _CACHE_LOCK:
        cache[key] = snapshot
        _prune_cache(cache)
    return dict(snapshot)


def _http_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    request_headers = {"Accept": "application/json", "User-Agent": "RoutePulse/1.0"}
    if headers:
        request_headers.update(headers)
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        request_headers.setdefault("Content-Type", "application/json")
    request = urllib.request.Request(url, data=data, headers=request_headers, method=method)
    with urllib.request.urlopen(request, timeout=LIVE_TELEMETRY_TIMEOUT_SECONDS) as response:
        payload = response.read().decode("utf-8")
    parsed = json.loads(payload) if payload else {}
    if not isinstance(parsed, dict):
        raise ValueError("Unexpected provider response")
    return parsed


def _fallback_weather(city: str) -> dict[str, Any]:
    return {
        "status": "fallback",
        "city": city,
        "condition": "Fallback",
        "temperature_c": None,
        "wind_kph": None,
        "visibility_km": None,
        "flags": [],
    }


def _weather_flags(
    *,
    heavy_rain: bool,
    fog: bool,
    temperature_c: float | None,
    wind_kph: float | None,
) -> list[str]:
    flags: list[str] = []
    if heavy_rain:
        flags.append("heavy_rain")
    if fog:
        flags.append("fog_visibility")
    if temperature_c is not None and temperature_c >= 40.0:
        flags.append("extreme_heat")
    if wind_kph is not None and wind_kph >= 50.0:
        flags.append("severe_wind")
    return flags


def _openweather_lookup(city: str, coords: tuple[float, float], key: str) -> dict[str, Any]:
    lat, lon = coords
    query = urllib.parse.urlencode(
        {"lat": f"{lat:.4f}", "lon": f"{lon:.4f}", "appid": key, "units": "metric"}
    )
    data = _http_json(f"https://api.openweathermap.org/data/2.5/weather?{query}")
    main = data.get("main") or {}
    wind = data.get("wind") or {}
    weather_list = data.get("weather") or []
    primary = weather_list[0] if weather_list and isinstance(weather_list[0], dict) else {}
    weather_id = int(primary.get("id") or 0)
    primary_main = str(primary.get("main") or "")
    description = str(primary.get("description") or "").lower()
    temperature_c = float(main["temp"]) if main.get("temp") is not None else None
    wind_kph = float(wind["speed"]) * 3.6 if wind.get("speed") is not None else None
    visibility_m = data.get("visibility")
    visibility_km = round(float(visibility_m) / 1000.0, 1) if visibility_m is not None else None
    rain = data.get("rain") or {}
    rain_mm = None
    if rain.get("1h") is not None:
        rain_mm = float(rain["1h"])
    elif rain.get("3h") is not None:
        rain_mm = float(rain["3h"]) / 3.0

    heavy_rain = bool(
        (rain_mm is not None and rain_mm >= 7.5)
        or weather_id in {502, 503, 504, 522, 531}
        or primary_main == "Thunderstorm"
        or "heavy" in description and "rain" in description
    )
    fog = bool(
        weather_id in {741}
        or (visibility_km is not None and visibility_km <= 2.0)
        or (weather_id in {701, 711, 721, 731, 751, 761, 762} and (visibility_km is None or visibility_km <= 5.0))
    )

    if primary_main == "Thunderstorm" or 200 <= weather_id < 300:
        condition = "Thunderstorm"
    elif weather_id in {502, 503, 504, 522, 531} or (heavy_rain and "rain" in (primary_main.lower() + " " + description)):
        condition = "Heavy rain"
    elif 500 <= weather_id < 600 or "rain" in primary_main.lower():
        condition = "Heavy rain" if heavy_rain else "Rain"
    elif 600 <= weather_id < 700 or "snow" in primary_main.lower():
        condition = "Snow"
    elif fog:
        condition = "Fog"
    elif 700 <= weather_id < 800:
        condition = "Haze"
    elif primary_main == "Clouds" or "cloud" in description:
        condition = "Cloudy"
    else:
        condition = "Clear"

    flags = _weather_flags(
        heavy_rain=heavy_rain,
        fog=fog,
        temperature_c=temperature_c,
        wind_kph=wind_kph,
    )
    return {
        "status": "live",
        "city": city,
        "condition": condition,
        "temperature_c": round(temperature_c, 1) if temperature_c is not None else None,
        "wind_kph": round(wind_kph, 1) if wind_kph is not None else None,
        "visibility_km": visibility_km,
        "flags": flags,
    }


def _weatherapi_lookup(city: str, coords: tuple[float, float], key: str) -> dict[str, Any]:
    lat, lon = coords
    query = urllib.parse.urlencode({"key": key, "q": f"{lat:.4f},{lon:.4f}", "aqi": "no"})
    data = _http_json(f"https://api.weatherapi.com/v1/current.json?{query}")
    current = data.get("current") or {}
    info = current.get("condition") or {}
    text = str(info.get("text") or "").lower()
    code = int(info.get("code") or 0)
    temperature_c = float(current["temp_c"]) if current.get("temp_c") is not None else None
    wind_kph = float(current["wind_kph"]) if current.get("wind_kph") is not None else None
    visibility_km = float(current["vis_km"]) if current.get("vis_km") is not None else None
    precip_mm = float(current["precip_mm"]) if current.get("precip_mm") is not None else None

    heavy_rain = bool(
        (precip_mm is not None and precip_mm >= 7.5)
        or "heavy rain" in text
        or "torrential" in text
        or "thunder" in text
        or code in {1087, 1153, 1183, 1186, 1189, 1192, 1195, 1273, 1276, 1279, 1282}
    )
    fog = bool(
        "fog" in text
        or "mist" in text
        or code in {1030, 1135, 1147}
        or (visibility_km is not None and visibility_km <= 2.0)
    )

    if "thunder" in text or code in {1087, 1273, 1276, 1279, 1282}:
        condition = "Thunderstorm"
    elif heavy_rain:
        condition = "Heavy rain"
    elif "rain" in text or "drizzle" in text or "shower" in text or 1150 <= code <= 1201 or 1240 <= code <= 1246:
        condition = "Rain"
    elif "snow" in text or "sleet" in text or "ice" in text or code in {1066, 1114, 1117, 1210, 1213, 1216, 1219, 1222, 1225}:
        condition = "Snow"
    elif fog:
        condition = "Fog"
    elif "haze" in text or "smoke" in text or "dust" in text or "sand" in text:
        condition = "Haze"
    elif "cloud" in text or "overcast" in text:
        condition = "Cloudy"
    else:
        condition = "Clear"

    flags = _weather_flags(
        heavy_rain=heavy_rain,
        fog=fog,
        temperature_c=temperature_c,
        wind_kph=wind_kph,
    )
    return {
        "status": "live",
        "city": city,
        "condition": condition,
        "temperature_c": round(temperature_c, 1) if temperature_c is not None else None,
        "wind_kph": round(wind_kph, 1) if wind_kph is not None else None,
        "visibility_km": round(visibility_km, 1) if visibility_km is not None else None,
        "flags": flags,
    }


def _get_weather(city_name: str) -> dict[str, Any]:
    city = _display_city(city_name)
    _display, coords = _resolve_hub(city_name)
    provider_key = ""
    provider = ""
    if OPENWEATHER_API_KEY:
        provider = "openweather"
        provider_key = OPENWEATHER_API_KEY
    elif WEATHERAPI_KEY:
        provider = "weatherapi"
        provider_key = WEATHERAPI_KEY
    if not provider_key or coords is None:
        return _fallback_weather(city)

    cache_key = (provider, _normalize_city(city_name), _ttl_bucket())

    def compute() -> dict[str, Any]:
        if provider == "openweather":
            return _openweather_lookup(city, coords, provider_key)
        return _weatherapi_lookup(city, coords, provider_key)

    return _cache_get_or_compute(
        _WEATHER_CACHE, cache_key, compute, lambda: _fallback_weather(city)
    )


def _parse_duration_seconds(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().lower()
    if not text:
        return None
    try:
        if text.endswith("ms"):
            return float(text[:-2]) / 1000.0
        if text.endswith("s"):
            return float(text[:-1])
        return float(text)
    except ValueError:
        return None


def _google_routes_lookup(
    origin_coords: tuple[float, float],
    destination_coords: tuple[float, float],
    key: str,
    static_distance_km: float,
) -> dict[str, Any]:
    lat1, lon1 = origin_coords
    lat2, lon2 = destination_coords
    body = {
        "origin": {"location": {"latLng": {"latitude": lat1, "longitude": lon1}}},
        "destination": {"location": {"latLng": {"latitude": lat2, "longitude": lon2}}},
        "travelMode": "DRIVE",
        "routingPreference": "TRAFFIC_AWARE",
        "computeAlternativeRoutes": False,
        "units": "METRIC",
    }
    data = _http_json(
        "https://routes.googleapis.com/directions/v2:computeRoutes",
        method="POST",
        headers={
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters",
        },
        body=body,
    )
    routes = data.get("routes") or []
    if not routes or not isinstance(routes[0], dict):
        raise ValueError("No route returned")
    route = routes[0]
    live_seconds = _parse_duration_seconds(route.get("duration"))
    normal_seconds = _parse_duration_seconds(route.get("staticDuration"))
    if live_seconds is None:
        raise ValueError("Missing live duration")
    if normal_seconds is None or normal_seconds <= 0:
        normal_seconds = live_seconds
    distance_m = route.get("distanceMeters")
    live_distance_km = (
        float(distance_m) / 1000.0 if distance_m is not None else float(static_distance_km)
    )
    live_min = live_seconds / 60.0
    normal_min = normal_seconds / 60.0
    ratio = live_min / max(normal_min, 1.0)
    return {
        "traffic_status": "live",
        "live_distance_km": round(live_distance_km, 1),
        "normal_duration_min": round(normal_min, 1),
        "traffic_duration_min": round(live_min, 1),
        "traffic_ratio": round(ratio, 3),
    }


def _tomtom_routes_lookup(
    origin_coords: tuple[float, float],
    destination_coords: tuple[float, float],
    key: str,
    static_distance_km: float,
) -> dict[str, Any]:
    lat1, lon1 = origin_coords
    lat2, lon2 = destination_coords
    locations = f"{lat1:.4f},{lon1:.4f}:{lat2:.4f},{lon2:.4f}"
    query = urllib.parse.urlencode(
        {
            "key": key,
            "traffic": "true",
            "travelMode": "car",
            "routeType": "fastest",
            "computeTravelTimeFor": "all",
        }
    )
    data = _http_json(f"https://api.tomtom.com/routing/1/calculateRoute/{locations}/json?{query}")
    routes = data.get("routes") or []
    if not routes or not isinstance(routes[0], dict):
        raise ValueError("No route returned")
    summary = routes[0].get("summary") or {}
    live_seconds = summary.get("travelTimeInSeconds")
    if live_seconds is None:
        raise ValueError("Missing live travel time")
    live_seconds = float(live_seconds)
    normal_seconds = summary.get("noTrafficTravelTimeInSeconds")
    if normal_seconds is None:
        normal_seconds = summary.get("historicTrafficTravelTimeInSeconds")
    normal_seconds = float(normal_seconds) if normal_seconds is not None and float(normal_seconds) > 0 else live_seconds
    distance_m = summary.get("lengthInMeters")
    live_distance_km = (
        float(distance_m) / 1000.0 if distance_m is not None else float(static_distance_km)
    )
    live_min = live_seconds / 60.0
    normal_min = normal_seconds / 60.0
    ratio = live_min / max(normal_min, 1.0)
    return {
        "traffic_status": "live",
        "live_distance_km": round(live_distance_km, 1),
        "normal_duration_min": round(normal_min, 1),
        "traffic_duration_min": round(live_min, 1),
        "traffic_ratio": round(ratio, 3),
    }


def _fallback_traffic(static_distance_km: float) -> dict[str, Any]:
    return {
        "traffic_status": "fallback",
        "live_distance_km": round(float(static_distance_km), 1),
        "normal_duration_min": None,
        "traffic_duration_min": None,
        "traffic_ratio": 1.0,
    }


def _get_traffic(
    origin_name: str,
    destination_name: str,
    static_distance_km: float,
) -> dict[str, Any]:
    origin_key = _normalize_city(origin_name)
    destination_key = _normalize_city(destination_name)
    _origin_display, origin_coords = _resolve_hub(origin_name)
    _destination_display, destination_coords = _resolve_hub(destination_name)
    provider = ""
    provider_key = ""
    if GOOGLE_MAPS_ROUTES_API_KEY:
        provider = "google"
        provider_key = GOOGLE_MAPS_ROUTES_API_KEY
    elif TOMTOM_API_KEY:
        provider = "tomtom"
        provider_key = TOMTOM_API_KEY
    if not provider_key or origin_coords is None or destination_coords is None:
        return _fallback_traffic(static_distance_km)

    cache_key = (provider, origin_key, destination_key, _ttl_bucket())

    def compute() -> dict[str, Any]:
        if provider == "google":
            return _google_routes_lookup(
                origin_coords, destination_coords, provider_key, static_distance_km
            )
        return _tomtom_routes_lookup(
            origin_coords, destination_coords, provider_key, static_distance_km
        )

    return _cache_get_or_compute(
        _TRAFFIC_CACHE, cache_key, compute, lambda: _fallback_traffic(static_distance_km)
    )


def get_live_telemetry(
    route: str,
    origin_region: str | None,
    destination_region: str | None,
    distance_km: float,
) -> dict[str, Any]:
    """Return live weather and traffic data with safe static fallbacks."""
    origin, destination = _split_route(route, origin_region, destination_region)
    origin_weather = _get_weather(origin)
    destination_weather = _get_weather(destination)
    weather_status = (
        "live"
        if origin_weather["status"] == "live" or destination_weather["status"] == "live"
        else "fallback"
    )
    flag_order = ["heavy_rain", "fog_visibility", "extreme_heat", "severe_wind"]
    combined_flags = set(origin_weather.get("flags", [])) | set(destination_weather.get("flags", []))
    weather_flags = [flag for flag in flag_order if flag in combined_flags]
    traffic = _get_traffic(origin, destination, distance_km)
    return {
        "weather_status": weather_status,
        "traffic_status": traffic["traffic_status"],
        "origin_weather": origin_weather,
        "destination_weather": destination_weather,
        "weather_flags": weather_flags,
        "live_distance_km": traffic["live_distance_km"],
        "normal_duration_min": traffic["normal_duration_min"],
        "traffic_duration_min": traffic["traffic_duration_min"],
        "traffic_ratio": traffic["traffic_ratio"],
    }


def clear_live_telemetry_cache() -> None:
    with _CACHE_LOCK:
        _WEATHER_CACHE.clear()
        _TRAFFIC_CACHE.clear()
