-- 仅用于本地开发：允许 app 用户创建 Prisma migrate dev 所需的影子库。
GRANT CREATE, DROP, ALTER, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON *.* TO 'app'@'%';
FLUSH PRIVILEGES;
