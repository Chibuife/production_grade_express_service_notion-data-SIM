# Production-Grade Task Tracker

## Dynamic Sharding for Workspace Data

This service implements a compact, production-style sharding model for workspace-scoped document storage. Instead of storing every workspace in a single database, the application routes each workspace to a dedicated physical database shard, which keeps the data plane partitioned and makes the architecture easier to scale.

### What the sharding model does

- Each workspace is assigned to exactly one shard.
- The shard mapping is stored in a router database.
- The actual pages and blocks for that workspace live in the selected shard database.
- When the current shard pool reaches its configured capacity, the service provisions a new shard dynamically.

### Core idea

The service uses a router database for global metadata and a set of physical shard databases for workspace data:

- Router DB: stores workspace metadata, membership, and shard mappings.
- Shard DBs: store pages and blocks for the workspaces assigned to each shard.

This follows a small-scale version of the sharding pattern used in larger multi-tenant systems.

### Key components

- [src/controller/workspaceController.ts](src/controller/workspaceController.ts): creates workspaces, chooses a shard, provisions a new shard if needed, and writes the shard mapping.
- [src/services/shardResolver.ts](src/services/shardResolver.ts): resolves a workspace ID to the correct shard.
- [src/config/poolManager.ts](src/config/poolManager.ts): manages PostgreSQL pools for the router and shard databases.
- [src/services/workspaceAccess.ts](src/services/workspaceAccess.ts): enforces workspace membership authorization before data access.

### How workspace creation works

1. A request arrives to create a workspace.
2. The service acquires an advisory lock to avoid concurrent shard provisioning races.
3. It checks whether an existing shard still has capacity.
4. If no shard has room, it creates a new physical database.
5. The workspace is inserted into the router database.
6. The workspace is associated with its owner.
7. A mapping is stored in the workspace_shards table.
8. The response returns the workspace details and the assigned shard name.

### Important tables

#### Router database

- workspaces: holds the top-level workspace record.
- workspace_members: stores which users belong to each workspace.
- workspace_shards: maps workspace_id to shard_name.

#### Shard database

- pages: stores page records for a workspace.
- blocks: stores block records using JSONB content plus strongly typed columns.

### Current implementation notes

The current prototype uses a lightweight dynamic-sharding flow for demonstration purposes:

- The shard selection is based on available capacity and provisioning logic.
- The capacity threshold is intentionally small for testing.
- The design is suitable for a small-scale service and can later be extended to a true deterministic hash-based router.

### Example flow

```text
Client
  -> POST /workspaces
  -> choose shard
  -> create shard if needed
  -> insert workspace metadata
  -> store workspace -> shard mapping
  -> return workspace and shard
```

### API behavior

#### Create workspace

Endpoint: POST /workspaces

Request body:

- name: workspace name
- description: optional description
- slug: optional slug
- owner_id: owner user ID
- icon_url: optional icon URL
- banner_url: optional banner URL

---

CREATE TABLE workspace_shards (
    workspace_id UUID PRIMARY KEY,
    shard_name VARCHAR(50) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);


CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name VARCHAR(255) NOT NULL,

    email VARCHAR(255) UNIQUE NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


CREATE TABLE workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name VARCHAR(255) NOT NULL,

    description TEXT,

    slug VARCHAR(150) UNIQUE,

    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    icon_url TEXT,

    banner_url TEXT,

    is_archived BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


CREATE TABLE workspace_members (

    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,

    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    role VARCHAR(30) NOT NULL DEFAULT 'member',

    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY(workspace_id, user_id)
);



CREATE TABLE pages (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,

    title VARCHAR(255) NOT NULL,

    parent_page_id UUID REFERENCES pages(id),

    created_by UUID REFERENCES users(id),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);



CREATE TABLE blocks (

    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,

    page_id UUID NOT NULL REFERENCES pages(id) ON DELETE CASCADE,

    parent_block_id UUID REFERENCES blocks(id) ON DELETE CASCADE,

    created_by UUID REFERENCES users(id),

    type VARCHAR(50) NOT NULL,

    position NUMERIC(20,10) NOT NULL,

    content JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);




Overview

The createWorkspace controller is responsible for creating a new workspace in a horizontally sharded architecture. It automatically determines which database shard should store the workspace, provisions a new shard when necessary, and ensures metadata consistency through transactions.

The function follows a two-phase process:

Infrastructure Allocation Phase
Select an existing shard with available capacity.
Provision a new shard if all existing shards are full.
Metadata Registration Phase
Register the workspace inside the routing database.
Associate the workspace with its owner.
Store the shard mapping.

If any phase fails, the function performs cleanup to prevent orphaned infrastructure.

Endpoint
POST /workspaces
Request Body
Field	Type	Required	Description
name	string	✅	Workspace name
description	string	❌	Workspace description
slug	string	❌	Custom workspace slug
owner_id	UUID	✅	User creating the workspace
icon_url	string	❌	Workspace icon
banner_url	string	❌	Workspace banner

Example:

{
  "name": "Acme Workspace",
  "description": "Internal collaboration",
  "owner_id": "1d82d7cb-2bfa-4f4c-9b26-62f33ef2c8ab",
  "icon_url": "https://...",
  "banner_url": "https://..."
}
High-Level Flow
Client
   │
   ▼
Validate Request
   │
   ▼
Acquire Advisory Lock
   │
   ▼
Find Available Shard
   │
   ├──────────────┐
   │              │
Available      No Available
Shard          Shard
   │              │
   │          Create New Shard
   │              │
   └──────┬───────┘
          ▼
Begin Transaction
          │
          ▼
Insert Workspace
          │
          ▼
Insert Owner Membership
          │
          ▼
Insert Workspace → Shard Mapping
          │
          ▼
Commit Transaction
          │
          ▼
Return Workspace
Step-by-Step Explanation
1. Validate Input
const { name, owner_id } = req.body;

if (!name || !owner_id) {
    return res.status(400).json({
        error: "Missing required fields."
    });
}

The controller verifies that the required fields exist before any database operation.

Required fields:

Workspace name
Workspace owner
2. Generate Workspace Metadata
const workspaceId = uuidv4();
const workspaceSlug = slug
    ? slug.trim()
    : createSlug(name);

A unique identifier is generated for the workspace.

If the client does not provide a slug, one is automatically generated from the workspace name.

Example:

My Awesome Workspace

becomes

my-awesome-workspace
3. Connect to the Router Database
const routerClient = await getPool("router_db").connect();

The router database stores global metadata only.

It does not contain workspace business data.

Example tables:

workspaces

workspace_members

workspace_shards
Infrastructure Allocation Phase

This phase decides where the workspace should live.

4. Acquire an Advisory Lock
SELECT pg_advisory_lock(12345)

This prevents multiple requests from attempting to provision shards simultaneously.

Without the lock:

Request A
Request B

Both discover:
Shard Full

↓

Both create a new shard

↓

Two unnecessary databases created

With the advisory lock:

Request A acquires lock

↓

Request B waits

↓

Request A finishes

↓

Request B checks again

↓

Reuses the newly created shard

This prevents allocation races.

5. Search for a Shard With Available Capacity
SELECT shard_name
FROM workspace_shards
GROUP BY shard_name
HAVING COUNT(workspace_id) < MAX_WORKSPACES_PER_SHARD
LIMIT 1

Example:

Shard	Workspaces
shard_1	250
shard_2	98
shard_3	250

Maximum:

250 workspaces/shard

The query returns:

shard_2
6. Provision a New Shard if Necessary

If no shard has capacity:

targetShard = `shard_${uuidv4()}`;
await createShard(targetShard);

Example:

shard_f6b99a13

The provisioning process may:

Create a PostgreSQL database
Run schema migrations
Create indexes
Seed initial tables
Register the shard for future allocations
7. Release the Advisory Lock
SELECT pg_advisory_unlock(12345)

This occurs in a finally block to guarantee that the lock is released even if an error occurs.

Metadata Registration Phase

Once infrastructure is ready, metadata is stored atomically.

8. Begin Transaction
BEGIN

All metadata operations either succeed together or fail together.

9. Insert Workspace
INSERT INTO workspaces (...)

Example:

id	name	slug
UUID	Acme	acme
10. Create Owner Membership
INSERT INTO workspace_members

Example:

Workspace	User	Role
UUID	UUID	owner

The creator automatically becomes the owner.

11. Store Shard Mapping
INSERT INTO workspace_shards

Example:

Workspace	Shard
UUID	shard_7

This mapping allows the application to route future requests to the correct shard.

12. Commit Transaction
COMMIT

Only after all inserts succeed are the changes permanently saved.

Failure Handling
Infrastructure Failure

If shard allocation or provisioning fails:

Acquire Lock

↓

Create Shard

↓

Failure

↓

Return HTTP 500

No metadata is written.

Metadata Failure

If metadata insertion fails:

Shard Created

↓

Insert Workspace

↓

Failure

↓

ROLLBACK

↓

Delete Newly Created Shard

This prevents orphaned databases.

Cleanup logic:

await dropShard(targetShard)
Response
Success (201 Created)
{
  "workspace": {
    "id": "5ef6...",
    "name": "Acme Workspace",
    "description": "Internal collaboration",
    "slug": "acme-workspace",
    "owner_id": "1d82d7cb-2bfa-4f4c-9b26-62f33ef2c8ab",
    "icon_url": null,
    "banner_url": null
  },
  "shard": "shard_3",
  "provisionedNewDatabase": false
}
Error (400 Bad Request)
{
  "error": "Missing required fields."
}
Error (500 Internal Server Error)

Infrastructure allocation failed:

{
  "error": "Failed to allocate infrastructure shard."
}

Metadata registration failed:

{
  "error": "Failed to register workspace metadata."
}
Database Tables Involved
workspaces

Stores global workspace metadata.

Column	Description
id	Workspace ID
name	Workspace name
description	Description
slug	URL-friendly identifier
owner_id	Workspace owner
icon_url	Icon URL
banner_url	Banner URL
workspace_members

Stores workspace membership and roles.

Column	Description
workspace_id	Workspace ID
user_id	Member ID
role	Member role (e.g., owner, admin, member)
workspace_shards

Stores the routing information that maps each workspace to its assigned shard.

Column	Description
workspace_id	Workspace ID
shard_name	Physical database shard
Design Considerations
Scalability: Workspaces are distributed across multiple database shards, allowing horizontal scaling as the number of tenants grows.
Concurrency Safety: A PostgreSQL advisory lock prevents multiple concurrent requests from provisioning redundant shards.
Atomic Metadata Writes: All metadata changes are wrapped in a single transaction, ensuring consistency if any step fails.
Automatic Capacity Management: Existing shards are reused until they reach MAX_WORKSPACES_PER_SHARD, after which a new shard is provisioned automatically.
Resource Cleanup: If metadata registration fails after a new shard is created, the unused shard is deleted to avoid orphaned infrastructure.
Routing Efficiency: The workspace_shards table serves as a central routing map, allowing the application to quickly determine which database shard holds a workspace's data.# production_grade_express_service_notion-data-SIM
