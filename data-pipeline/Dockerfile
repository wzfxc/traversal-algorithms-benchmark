FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml build_city.py config.py export_format.py cities.yaml ./
RUN pip install --no-cache-dir .

ENV PYTHONUTF8=1
ENTRYPOINT ["python"]
