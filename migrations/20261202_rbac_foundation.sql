CREATE TABLE roles (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE permissions (code text PRIMARY KEY, module text NOT NULL, action text NOT NULL, description text NOT NULL);
CREATE TABLE user_roles (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, role_id bigint NOT NULL REFERENCES roles(id) ON DELETE CASCADE, PRIMARY KEY(user_id,role_id));
CREATE TABLE role_permissions (role_id bigint NOT NULL REFERENCES roles(id) ON DELETE CASCADE, permission_code text NOT NULL REFERENCES permissions(code), PRIMARY KEY(role_id,permission_code));
CREATE TABLE user_permissions (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, permission_code text NOT NULL REFERENCES permissions(code), allowed boolean NOT NULL, PRIMARY KEY(user_id,permission_code));
CREATE TABLE permission_audit_logs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action text NOT NULL, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX user_roles_role_idx ON user_roles(role_id);
INSERT INTO permissions(code,module,action,description)
SELECT m||'.'||a,m,a,m||' / '||a FROM (VALUES
 ('users',ARRAY['read','delete','update','assign_roles']),('roles',ARRAY['read','manage']),('courses',ARRAY['read','create','update','delete']),('enrollments',ARRAY['read','update','delete']),('payments',ARRAY['read','update','delete','validate']),('certificates',ARRAY['read','create','update','delete']),('psychometric',ARRAY['read','manage']),('affiliates',ARRAY['read','manage']),('dashboard',ARRAY['read']),('settings',ARRAY['read','manage'])
) AS catalog(m,actions) CROSS JOIN LATERAL unnest(actions) AS a;
-- Preserve legacy labels without guessing grants for unknown or scoped profiles.
INSERT INTO roles(code,name) SELECT DISTINCT 'legacy:'||lower(regexp_replace(trim(coalesce(role,'student')),'[-_ ]','','g')), 'Perfil migrado: '||lower(regexp_replace(trim(coalesce(role,'student')),'[-_ ]','','g')) FROM users;
INSERT INTO user_roles(user_id,role_id) SELECT u.id,r.id FROM users u JOIN roles r ON r.code='legacy:'||lower(regexp_replace(trim(coalesce(u.role,'student')),'[-_ ]','','g'));
-- No automatic grants: mapping and enforcement are separate, reviewed steps.
INSERT INTO permission_audit_logs(action,details) SELECT 'legacy_import',jsonb_build_object('assignments',count(*)) FROM user_roles;
