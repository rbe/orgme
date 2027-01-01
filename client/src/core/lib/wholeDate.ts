/** Whether a date field holds a date. A year that is typed digit by digit passes years such as 0202. */
export const isWholeDate = (date: string) => date >= "1900-01-01";
