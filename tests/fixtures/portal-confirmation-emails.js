// Made-up employers; the layouts copy real confirmation emails from five recruitment systems.
export const at = day => Date.parse(day + 'T12:00:00Z');
export const EMAILS = {
  bamboo: {messageId: 'm1', fromName: 'NorthForge', fromAddress: 'notifications@app.bamboohr.com', subject: 'Thank you for applying at NorthForge', internalDate: at('2026-12-27'),
    text: 'NorthForge\nThanks!\nWe received your application.\nHi Sam,\nThank you so much for your interest in NorthForge and for taking the time to apply for the Agile Project Manager position. We just wanted to let you know that we received your application.'},
  tenant: {messageId: 'm2', fromName: '', fromAddress: 'harwick@myworkday.com', subject: 'Harwick Careers – Thank you for applying', internalDate: at('2026-12-27'),
    text: 'Hi, Sam\nThank you for applying for a role at Harwick.\nWe’ve received your application and it will now be carefully reviewed by our team. We’ll be in touch once we’ve completed this stage to let you know about the outcome.'},
  greenhouse: {messageId: 'm3', fromName: '', fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'Thank you for applying to Blue Otter', internalDate: at('2026-12-11'),
    text: 'Hi Sam,\nThanks for applying to Blue Otter. Your application for Senior Delivery Lead has been received and we will review it over the next couple of days.\nIf your application seems like a good fit for the position we will contact you soon.'},
  ownDomain: {messageId: 'm4', fromName: 'HR System', fromAddress: 'HRsystem@castellan.com', subject: 'Your application', internalDate: at('2026-11-30'),
    text: 'Dear Sam,\nThank you for your interest in the position of Agile Delivery, Scrum and Coaching - Consultant/Senior Consultant - Digital Excellence. Our Talent Acquisition Team will review your application and be in touch shortly.\nIf you need to reset your password, please click here: https://career.example.test/x'},
  titleSubject: {messageId: 'm5', fromName: 'workday veridan', fromAddress: 'veridan@myworkday.com', subject: '- Principal Delivery Manager (Defence)', internalDate: at('2026-12-03'),
    text: 'Hi Sam\nThank you for taking the time to apply for the Principal Delivery Manager (Defence) position at Veridan. We really appreciate the effort you put into your application.'}
};
export const APPLICATIONS = [
  ['a1', 'NorthForge Ltd', 'Agile Project Manager'], ['a2', 'Harwick Building Society', 'Delivery Manager'], ['a3', 'Blue Otter', 'Senior Delivery Lead'],
  ['a4', 'Castellan', 'Agile Delivery, Scrum and Coaching - Consultant/Senior Consultant - Digital Excellence'], ['a5', 'Veridan', 'Principal Delivery Manager (Defence)'], ['a6', 'Veridan', 'Delivery Manager']
].map(([reviewId, organisation, jobTitle]) => ({reviewId, organisation, jobTitle, createdAt: at('2026-11-20'), route: 'portal', applied: false, reference: '', messageId: ''}));
