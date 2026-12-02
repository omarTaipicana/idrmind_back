INSERT INTO roles(code,name) VALUES ('legacy:student','Perfil migrado: student') ON CONFLICT(code) DO NOTHING;
CREATE FUNCTION rbac_assign_new_student() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF lower(trim(coalesce(NEW.role,'student')))='student' THEN
  INSERT INTO user_roles(user_id,role_id) SELECT NEW.id,id FROM roles WHERE code='legacy:student' ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER rbac_new_student AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION rbac_assign_new_student();
