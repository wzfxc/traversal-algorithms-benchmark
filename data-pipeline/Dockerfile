FROM python:3.12-slim

# pyosmium loads the system XML parser, which the slim image lacks.
RUN apt-get update && apt-get install -y --no-install-recommends libexpat1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml build_graphs.py builder.py config.py export_format.py extract.py regions.yaml ./
RUN pip install --no-cache-dir .

ENV PYTHONUTF8=1
ENTRYPOINT ["python"]
