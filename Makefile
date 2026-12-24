# Shortcuts for the npm scripts and Docker commands in CLAUDE.md. Run `make` for the list.
# Passwords with a $ sign: put them before make, as in PASSWORD='pa$s' make hash-password,
# since make itself would eat the $ in `make hash-password PASSWORD=...`.

.DEFAULT_GOAL := help
.PHONY: help install up start down stop restart status logs db psql backup dev test typecheck check \
	migrate seed hash-password set-password revoke-sessions desktop-dev desktop-build desktop-install desktop-open

help: ## Show this list
	@awk 'BEGIN { FS = ":.*## " } /^[a-z-]+:.*## / { printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

install: ## Install the npm packages
	npm install

# The whole app in Docker

up: ## Build and start the app in Docker (http://localhost:7887)
	docker compose up -d --build --wait

start: up ## Same as up

down: ## Stop the app (the database volume stays)
	docker compose down

stop: down ## Same as down

restart: ## Restart the containers without rebuilding
	docker compose restart

status: ## Show the containers and their health
	docker compose ps

logs: ## Follow the logs (SERVICE=server|web|postgres|rustfs for one)
	docker compose logs -f --tail=100 $(SERVICE)

# The database

db: ## Start only Postgres (127.0.0.1:5433) and RustFS (127.0.0.1:7889)
	docker compose -f docker-compose.yml -f docker/dev.yml up -d --wait postgres rustfs

psql: ## Open psql on the magnetary database
	docker compose exec postgres psql -U magnetary magnetary

backup: AT := $(shell date +%F-%H%M)
backup: ## Dump the database and the files to backups/magnetary-<date>-<time>.dump and .files.tgz
	@mkdir -p backups
	docker compose exec -T postgres pg_dump -U magnetary -Fc magnetary > backups/magnetary-$(AT).dump
	docker compose exec -T rustfs tar czf - -C /data . > backups/magnetary-$(AT).files.tgz
	@ls -lh backups/magnetary-$(AT).*

migrate: ## Run the pending migrations
	npm run db:migrate -w src/server

seed: ## Run every module's seed
	npm run seed -w src/server

# Local development (the server needs Rust: brew install rustup && rustup default stable)

dev: ## API on :4000 and Vite on :5173 (start Postgres with make db first)
	npm run dev

test: ## Run every test (needs make db)
	npm test

typecheck: ## Typecheck all three packages and lint the server
	npm run typecheck

check: typecheck test ## Typecheck, then test

# The Mac app (needs Rust: brew install rustup && rustup default stable)

DESKTOP_BUNDLE := src/desktop/src-tauri/target/universal-apple-darwin/release/bundle

desktop-dev: ## Run the Mac app against the Docker app on :7887 (start it with make up)
	npm run desktop:dev

desktop-build: ## Build the Mac app and its .dmg (SERVER=https://... to point it elsewhere than :7887)
	$(if $(SERVER),VITE_SERVER_URL=$(SERVER)) npm run desktop:build
	@ls $(DESKTOP_BUNDLE)/dmg/

desktop-install: desktop-build ## Build the Mac app and put it in /Applications (quits the running one first)
	-pkill -x magnetary
	rm -rf /Applications/Magnetary.app
	cp -R $(DESKTOP_BUNDLE)/macos/Magnetary.app /Applications/
	@# The build folder's copy goes, so Spotlight and Alfred find only the installed one.
	rm -rf $(DESKTOP_BUNDLE)/macos/Magnetary.app
	open /Applications/Magnetary.app

desktop-open: ## Open the last built .dmg
	open $(DESKTOP_BUNDLE)/dmg/*.dmg

# Accounts

hash-password: ## Print a hash for MAGNETARY_PASSWORD_HASH (PASSWORD=...)
	@test -n "$$PASSWORD" || { echo 'Usage: PASSWORD='"'"'...'"'"' make hash-password'; exit 1; }
	@npm run --silent hash-password -w src/server -- "$$PASSWORD"

set-password: ## Set anyone's password (EMAIL=... PASSWORD=...)
	@test -n "$$EMAIL" -a -n "$$PASSWORD" || { echo 'Usage: EMAIL=... PASSWORD='"'"'...'"'"' make set-password'; exit 1; }
	@npm run --silent set-password -w src/server -- "$$EMAIL" "$$PASSWORD"

revoke-sessions: ## Log everyone out (EMAIL=... for one person)
	npm run revoke-sessions -w src/server $(if $(EMAIL),-- --user $(EMAIL))
