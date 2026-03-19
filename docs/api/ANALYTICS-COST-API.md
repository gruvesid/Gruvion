# Analytics & Cost Tracking API

> Organization-level analytics, cost tracking, and usage trends.

## Overview

The Analytics API provides:

- **Cost Summaries** - Token usage and costs per organization
- **Cost Comparison** - Compare costs across organizations
- **Usage Trends** - Historical usage patterns and growth
- **Billing Data** - Export data for invoicing

## Base URL

```
/v1/analytics
```

## Authentication

All endpoints require Bearer token authentication.
Cost comparison endpoints require admin permissions.

---

## Endpoints

### Get Organization Cost Summary

```http
GET /v1/analytics/costs/org
```

Get cost summary for the current organization.

**Query Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `startDate` | string | 30 days ago | ISO date string |
| `endDate` | string | today | ISO date string |
| `groupBy` | string | `day` | `day`, `week`, `month` |

**Response:**
```json
{
  "orgId": "org-123",
  "orgName": "Acme Corp",
  "period": {
    "start": "2024-01-01",
    "end": "2024-01-31"
  },
  "summary": {
    "totalCost": 156.42,
    "totalTokens": 2845000,
    "inputTokens": 2340000,
    "outputTokens": 505000,
    "requestCount": 12450,
    "averageCostPerRequest": 0.0126
  },
  "breakdown": {
    "byModel": [
      {
        "model": "gpt-4-turbo",
        "cost": 98.50,
        "tokens": 1250000,
        "requests": 4200
      },
      {
        "model": "gpt-3.5-turbo",
        "cost": 12.30,
        "tokens": 890000,
        "requests": 5100
      },
      {
        "model": "text-embedding-3-small",
        "cost": 45.62,
        "tokens": 705000,
        "requests": 3150
      }
    ],
    "byFeature": [
      {
        "feature": "search",
        "cost": 65.20,
        "requests": 8500
      },
      {
        "feature": "chat",
        "cost": 78.40,
        "requests": 2800
      },
      {
        "feature": "indexing",
        "cost": 12.82,
        "requests": 1150
      }
    ]
  },
  "daily": [
    {
      "date": "2024-01-01",
      "cost": 4.52,
      "tokens": 89000,
      "requests": 380
    }
  ]
}
```

---

### Compare Organization Costs

```http
GET /v1/analytics/costs/comparison
```

**Requires:** `admin:read` permission

Compare costs across multiple organizations.

**Query Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `startDate` | string | 30 days ago | ISO date string |
| `endDate` | string | today | ISO date string |
| `sortBy` | string | `cost` | `cost`, `tokens`, `requests` |
| `limit` | number | 20 | Max organizations to return |

**Response:**
```json
{
  "period": {
    "start": "2024-01-01",
    "end": "2024-01-31"
  },
  "organizations": [
    {
      "orgId": "org-123",
      "orgName": "Acme Corp",
      "totalCost": 156.42,
      "totalTokens": 2845000,
      "requestCount": 12450,
      "costPerUser": 15.64,
      "userCount": 10,
      "percentOfTotal": 35.2
    },
    {
      "orgId": "org-456",
      "orgName": "Tech Inc",
      "totalCost": 98.20,
      "totalTokens": 1820000,
      "requestCount": 8200,
      "costPerUser": 12.27,
      "userCount": 8,
      "percentOfTotal": 22.1
    }
  ],
  "totals": {
    "cost": 444.50,
    "tokens": 8240000,
    "requests": 34500,
    "organizations": 12
  }
}
```

---

### Get Usage Trends

```http
GET /v1/analytics/costs/trends
```

Get usage trends and growth metrics.

**Query Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `period` | string | `30d` | `7d`, `30d`, `90d`, `1y` |
| `metric` | string | `cost` | `cost`, `tokens`, `requests` |

**Response:**
```json
{
  "metric": "cost",
  "period": "30d",
  "current": {
    "value": 156.42,
    "start": "2024-01-01",
    "end": "2024-01-31"
  },
  "previous": {
    "value": 142.80,
    "start": "2023-12-02",
    "end": "2024-01-01"
  },
  "change": {
    "absolute": 13.62,
    "percentage": 9.54,
    "direction": "up"
  },
  "forecast": {
    "nextPeriod": 168.50,
    "confidence": 0.82
  },
  "trends": {
    "weekOverWeek": [
      { "week": "2024-W01", "value": 35.20, "change": 5.2 },
      { "week": "2024-W02", "value": 38.40, "change": 9.1 },
      { "week": "2024-W03", "value": 40.12, "change": 4.5 },
      { "week": "2024-W04", "value": 42.70, "change": 6.4 }
    ],
    "peakDay": {
      "date": "2024-01-15",
      "value": 8.20
    },
    "averageDaily": 5.21
  }
}
```

---

### Export Cost Data

```http
GET /v1/analytics/costs/export
```

Export cost data in CSV format for billing/accounting.

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| `startDate` | string | Start date (required) |
| `endDate` | string | End date (required) |
| `format` | string | `csv` or `json` |
| `includeDetails` | boolean | Include per-request details |

**Response:** CSV file download

```csv
date,org_id,org_name,model,feature,requests,input_tokens,output_tokens,cost
2024-01-01,org-123,Acme Corp,gpt-4-turbo,chat,45,125000,28000,3.42
2024-01-01,org-123,Acme Corp,gpt-3.5-turbo,search,280,89000,12000,0.28
```

---

## Cost Calculation

### Token Pricing (per 1K tokens)

| Model | Input | Output |
|-------|-------|--------|
| gpt-4-turbo | $0.01 | $0.03 |
| gpt-4o | $0.005 | $0.015 |
| gpt-3.5-turbo | $0.0005 | $0.0015 |
| text-embedding-3-small | $0.00002 | N/A |
| text-embedding-3-large | $0.00013 | N/A |

### Cost Formula

```
request_cost = (input_tokens * input_rate + output_tokens * output_rate) / 1000
```

---

## Alerting

### Set Budget Alert

```http
POST /v1/analytics/alerts/budget
```

**Request Body:**
```json
{
  "threshold": 500.00,
  "period": "month",
  "notifyAt": [50, 75, 90, 100],
  "notifyEmail": ["admin@example.com"],
  "notifySlack": true
}
```

**Response:**
```json
{
  "alert": {
    "id": "alert-123",
    "threshold": 500.00,
    "currentUsage": 156.42,
    "percentUsed": 31.28,
    "nextNotifyAt": 50
  }
}
```

### List Budget Alerts

```http
GET /v1/analytics/alerts/budget
```

**Response:**
```json
{
  "alerts": [
    {
      "id": "alert-123",
      "threshold": 500.00,
      "period": "month",
      "currentUsage": 156.42,
      "percentUsed": 31.28,
      "status": "active",
      "lastTriggered": null
    }
  ]
}
```

---

## Examples

### Monthly Cost Report

```bash
curl "http://localhost:4001/v1/analytics/costs/org?\
startDate=2024-01-01&\
endDate=2024-01-31&\
groupBy=day" \
  -H "Authorization: Bearer <token>"
```

### Week-over-Week Comparison

```bash
curl "http://localhost:4001/v1/analytics/costs/trends?\
period=30d&\
metric=cost" \
  -H "Authorization: Bearer <token>"
```

### Export for Billing

```bash
curl "http://localhost:4001/v1/analytics/costs/export?\
startDate=2024-01-01&\
endDate=2024-01-31&\
format=csv" \
  -H "Authorization: Bearer <token>" \
  -o january-costs.csv
```

---

## Dashboard Integration

The cost data powers the Analytics dashboard UI:

| Tab | Endpoint | Data |
|-----|----------|------|
| Overview | `/costs/org` | Summary metrics |
| Trends | `/costs/trends` | Growth charts |
| Breakdown | `/costs/org` | By model/feature |
| Compare | `/costs/comparison` | Org rankings (admin) |
