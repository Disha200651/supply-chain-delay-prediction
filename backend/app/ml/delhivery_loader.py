"""Turn delhivery_data.csv into one row per trip leg with a chronological split."""
import pandas as pd

KEYS = ["trip_uuid", "source_center", "destination_center"]


def load_delhivery(path, quantile: float = 0.75):
    raw = pd.read_csv(path, parse_dates=["trip_creation_time"])
    # actual_time and osrm_* are cumulative within a leg, so take the maximum.
    legs = raw.groupby(KEYS, as_index=False).agg(
        order_date=("trip_creation_time", "first"),
        route_type=("route_type", "first"),
        source_name=("source_name", "first"),
        destination_name=("destination_name", "first"),
        osrm_time=("osrm_time", "max"),
        osrm_distance=("osrm_distance", "max"),
        actual_time=("actual_time", "max"),  # outcome only, never a feature
    )
    legs = legs[legs["osrm_time"] > 0].sort_values("order_date").reset_index(drop=True)
    legs["route"] = (legs["source_name"].fillna(legs["source_center"]) + " → "
                     + legs["destination_name"].fillna(legs["destination_center"]))

    # Keep each trip entirely in train or in test.
    cutoff = legs["order_date"].quantile(0.8)
    train = legs[legs["order_date"] <= cutoff].copy()
    test = legs[legs["order_date"] > cutoff].copy()

    # "Delayed" = unusually slow against the routing estimate, set from train only.
    limit = (train["actual_time"] / train["osrm_time"]).quantile(quantile)
    for part in (train, test):
        part["is_delayed"] = (part["actual_time"] > limit * part["osrm_time"]).astype(int)
    return train, test, float(limit)


FEATURES = ["route", "route_type", "source_name", "destination_name",
            "osrm_time", "osrm_distance"]  # plus hour, weekday from order_date