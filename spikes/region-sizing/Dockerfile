# Prototype image for sizing region graphs. Build after the `pathfinding-pipeline` image.
FROM pathfinding-pipeline

RUN apt-get update && apt-get install -y --no-install-recommends osmium-tool \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir osmium

ENTRYPOINT ["python"]
