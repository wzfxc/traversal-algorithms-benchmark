FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml build_graphs.py builder.py config.py export_format.py extract.py regions.yaml ./
RUN pip install --no-cache-dir .

ENV PYTHONUTF8=1
ENTRYPOINT ["python"]
