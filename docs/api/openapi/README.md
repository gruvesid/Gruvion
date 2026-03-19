# OpenAPI Specifications

Machine-readable API specifications for code generation and documentation.

## Files

| File | Description | Endpoints |
|------|-------------|-----------|
| `gruveon-api.yaml` | Main index with auth and common schemas | Auth, Health |
| `go-links.yaml` | Short URL management | 5 endpoints |
| `enterprise-graph.yaml` | People, documents, teams, relationships | 12 endpoints |
| `personalization.yaml` | Activity tracking and search personalization | 5 endpoints |
| `analytics-costs.yaml` | Usage analytics and cost tracking | 6 endpoints |
| `orbit.yaml` | Vector operations and semantic search | 9 endpoints |
| `workflows.yaml` | Automation workflows | 12 endpoints |

## Usage

### Generate TypeScript Client

```bash
# Using openapi-generator
npx @openapitools/openapi-generator-cli generate \
  -i docs/api/openapi/gruveon-api.yaml \
  -g typescript-fetch \
  -o generated/ts-client

# Using openapi-typescript
npx openapi-typescript docs/api/openapi/gruveon-api.yaml \
  -o generated/api-types.ts
```

### Generate Python Client

```bash
npx @openapitools/openapi-generator-cli generate \
  -i docs/api/openapi/gruveon-api.yaml \
  -g python \
  -o generated/python-client
```

### Validate Specs

```bash
# Using swagger-cli
npx @apidevtools/swagger-cli validate docs/api/openapi/gruveon-api.yaml

# Validate all specs
for spec in docs/api/openapi/*.yaml; do
  npx @apidevtools/swagger-cli validate "$spec"
done
```

### View in Swagger UI

```bash
# Using docker
docker run -p 8080:8080 \
  -e SWAGGER_JSON=/specs/gruveon-api.yaml \
  -v $(pwd)/docs/api/openapi:/specs \
  swaggerapi/swagger-ui

# Then open http://localhost:8080
```

### Generate Documentation

```bash
# Using redoc-cli
npx @redocly/cli build-docs docs/api/openapi/gruveon-api.yaml \
  -o docs/api-reference.html
```

## Specification Details

### OpenAPI Version

All specs use **OpenAPI 3.0.3**.

### Authentication

Bearer token authentication is defined in the main spec and referenced by all others:

```yaml
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
      bearerFormat: JWT
```

### Common Patterns

**Pagination:**
```yaml
parameters:
  - name: limit
    in: query
    schema:
      type: integer
      default: 50
  - name: offset
    in: query
    schema:
      type: integer
      default: 0
```

**Error Response:**
```yaml
components:
  schemas:
    Error:
      type: object
      properties:
        error:
          type: object
          properties:
            code:
              type: string
            message:
              type: string
            details:
              type: object
```

## Maintaining Specs

When adding new endpoints:

1. Add to the appropriate spec file (e.g., `workflows.yaml`)
2. Define request/response schemas in `components/schemas`
3. Add to the index in `gruveon-api.yaml` description
4. Validate the spec
5. Regenerate clients if needed

### Naming Conventions

- **Operation IDs**: camelCase (e.g., `listGoLinks`, `createWorkflow`)
- **Schema names**: PascalCase (e.g., `GoLink`, `WorkflowRunResult`)
- **Path parameters**: kebab-case for resources, camelCase for IDs

## Integration

### Swagger UI in Development

Add to your Node.js API:

```typescript
import { serve, setup } from 'swagger-ui-express';
import spec from '../docs/api/openapi/gruveon-api.yaml';

app.use('/api-docs', serve, setup(spec));
```

### Postman Collection

Import specs directly into Postman:

1. File > Import
2. Select any `.yaml` file
3. Postman auto-generates collection
