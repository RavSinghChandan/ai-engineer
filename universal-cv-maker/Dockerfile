FROM python:3.13-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    tectonic \
    poppler-utils \
    && rm -rf /var/lib/apt/lists/*

# Copy project
COPY . .

# Install Python dependencies
RUN pip install --no-cache-dir -e .

# Create data directory
RUN mkdir -p data

# Expose port
EXPOSE 8000

# Run app
CMD ["uvicorn", "cvmaker.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
