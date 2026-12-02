# QServe live runner: headless Chrome + the simulator tests.
# Build from the repository root:  docker build -f sim_runner/Dockerfile .
FROM mcr.microsoft.com/playwright/python:v1.49.0-jammy
WORKDIR /app
COPY sim_runner/requirements.txt sim_runner/requirements.txt
RUN pip install --no-cache-dir -r sim_runner/requirements.txt
COPY ci ./ci
COPY sim_runner ./sim_runner
ENV PYTHONUNBUFFERED=1
CMD ["python", "sim_runner/runner.py"]
