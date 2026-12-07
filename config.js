// הגדרות חיבור. המפתח כאן ציבורי מטבעו – ההרשאות נאכפות בשרת
window.APP_CONFIG = {
  SUPABASE_URL: 'https://nulnsmvsqaavvsejnsya.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im51bG5zbXZzcWFhdnZzZWpuc3lhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NzA1OTEsImV4cCI6MjExMjI0NjU5MX0.VrbhrOFNVwKYmkIRfNKXMCem9X9SdfQcCWrTeqsNVn4',
  // דומיין פנימי לשמות המשתמש של הקמ"ט והספקים (לא נשלחים אליו מיילים)
  LOGIN_DOMAIN: 'havatzalot-meals.app',
  SUPPLIERS: [
    { id: 1, name: 'אקו' }, { id: 2, name: 'קופיסטאר משפטים' }, { id: 3, name: 'קופיסטאר מדויקים' },
    { id: 4, name: 'מאסט אנד מיו' }, { id: 5, name: 'קפה נטו' }
  ]
};
