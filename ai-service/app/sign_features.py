import math


FEATURE_COUNT = 63


def normalize_hand_features(features):
    if len(features) != FEATURE_COUNT:
        raise ValueError(f"Expected {FEATURE_COUNT} hand landmark values, found {len(features)}")

    points = [features[index:index + 3] for index in range(0, FEATURE_COUNT, 3)]
    wrist = points[0]
    palm_scale = math.sqrt(sum((points[9][axis] - wrist[axis]) ** 2 for axis in range(3)))
    palm_scale = max(palm_scale, 1e-6)

    normalized = []
    for index, point in enumerate(points):
        if index == 0:
            normalized.extend(wrist)
        else:
            normalized.extend((point[axis] - wrist[axis]) / palm_scale for axis in range(3))
    return normalized
